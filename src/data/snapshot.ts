// Ein Lese-Stand des ganzen Verzeichnisses für alle Lese-Tools (Option B aus dem Audit vom 2026-12-15): Der Worker liest
// Supabase mit dem Anon-Schlüssel, genau die öffentlichen Quellen der Seite (wie scripts/export-snapshot.mjs in
// tulimoa-astro-party), und baut daraus mit den kopierten Regeln (src/data/vendor) dieselben Listings wie die Seite.
//
// Cache: ein Stand gilt 300 Sekunden. Erst der Speicher im Isolate, dann caches.default (je Rechenzentrum geteilt), erst
// danach Supabase. Gleichzeitige Anfragen warten auf denselben Abruf (single flight). Schlägt das Lesen fehl, gilt der
// letzte Stand im Isolate weiter; gibt es keinen, melden die Tools busy:.
//
// Nie gelesen: listing_changes (Änderungen warten dort auf die Prüfung), view_count, launch_paid, visibility_choice,
// badge_*, mcp_verified, ai_usage. owner_id, author_id und die Konten im Team stehen nur intern im Stand (Reviews von
// Gründer und Team zählen nicht) und gehen nie in eine Ausgabe.
import { readAll, readIn, type ReadEnv } from './rest';
import { factsFromRows, toPublicListing, clean, type PublicListing } from './vendor/listing';
import { storedOf, type StoredScore } from './vendor/stored';
import { utcDay } from './vendor/order';
import type { Facts } from './vendor/compute';

type Row = Record<string, any>;

/** Wie lange ein Stand gilt. */
export const SNAPSHOT_TTL_SECONDS = 300;
/** Schlüssel im Edge-Cache. Bei einer Änderung am Aufbau von RawData die Zahl erhöhen. */
const CACHE_KEY = 'https://mcp-cache.tulimoa.internal/catalog/v2-1';
/** So lange wartet eine Anfrage auf den Abruf einer anderen, danach liest sie selbst (Workers kann fremde Anfragen abbrechen). */
const WAIT_MS = 10_000;

/** Spalten aus public_listings, nur was die Seite zeigt oder zum Rechnen braucht. owner_id bleibt intern. */
const LISTING_COLS = [
  'id', 'slug', 'owner_id', 'name', 'url', 'short_description', 'tagline', 'content_blocks', 'category', 'country',
  'pricing_model', 'pricing_detail', 'logo_url', 'founded_year', 'team_size', 'docs_url', 'mcp_server_url', 'mcp_docs_url',
  'mcp', 'agent_interfaces', 'data_region', 'eu_hosted', 'open_source', 'model_source', 'trains_on_customer_data',
  'funding_stage', 'promise_text', 'promise_minutes', 'test_class', 'changelog_url', 'last_active_at', 'checker_blocked',
  'published_at', 'content_updated_at',
].join(',');

/** Was aus der Datenbank kommt, so wie es im Edge-Cache liegt. */
export interface RawData {
  v: 1;
  fetchedAt: string;
  listings: Row[];
  scores: Row[];
  checks: Row[];
  runs: Row[];
  reviews: Row[];
  members: Row[];
  tools: Row[];
  profiles: Row[];
  helpful: Record<string, number>;
}

export type ReviewMinutes = 'under3' | '3to5' | '5to10' | 'over10' | 'never';
export type ReviewKeep = 'yes' | 'no' | 'unsure';

/** Eine angenommene Review, wie die Seite sie zeigt (reviewFromRow in data.ts). authorId nur intern. */
export interface ReviewItem {
  id: string;
  authorId: string | null;
  task: string;
  minutes: ReviewMinutes | null;
  stuck: string | null;
  keep: ReviewKeep | null;
  body: string;
  createdAt: string;
  triedViaTulimoa: boolean;
  helpful: number;
  reply: { body: string; createdAt: string } | null;
  /** Zählt für den Score: nicht vom Gründer und nicht aus dem Team. */
  countsForScore: boolean;
  /** Nur für öffentliche Profile mit eigener Seite (jede Person mit angenommener Review hat eine), sonst null. */
  author: { name: string; profileUrl: string } | null;
}

export interface Catalog {
  /** Wann aus der Datenbank gelesen wurde (ISO). */
  fetchedAt: string;
  /** Stichtag für Tage (UTC), der Tag des Lesens. */
  today: string;
  /** Alle live Listings, neueste Veröffentlichung zuerst. */
  listings: PublicListing[];
  bySlug: Map<string, PublicListing>;
  /** Angenommene Reviews je Slug, neueste zuerst. */
  reviewsBySlug: Map<string, ReviewItem[]>;
  /** Läufe des Tests je Slug (Arten wow_agent und wow_hand), neueste zuerst. */
  runsBySlug: Map<string, Row[]>;
  /** Suchtext je Slug, klein geschrieben. */
  haystack: Map<string, string>;
}

const REVIEW_MINUTES: ReviewMinutes[] = ['under3', '3to5', '5to10', 'over10', 'never'];
const REVIEW_KEEP: ReviewKeep[] = ['yes', 'no', 'unsure'];

// ---------------------------------------------------------------- Lesen

/** Liest alle Quellen einmal, jede Tabelle seitenweise. Wirft bei jedem Fehler. */
export async function fetchRaw(env: ReadEnv): Promise<RawData> {
  const fetchedAt = new Date().toISOString();
  const [listings, scores, checks, runs, reviews, members, tools] = await Promise.all([
    readAll(env, 'public_listings', `select=${LISTING_COLS}&order=published_at.desc,id.asc`),
    readScores(env),
    readAll(env, 'listing_checks', 'select=listing_id,line_key,state,value,found,source,checked_at&order=listing_id.asc,line_key.asc'),
    readAll(env, 'public_listing_check_runs', 'select=listing_id,kind,tool,test_class,finished_at,duration_seconds,kept,path_summary&kind=neq.site&order=listing_id.asc,started_at.asc,id.asc'),
    readAll(env, 'reviews', 'select=id,author_id,listing_id,body,created_at,task,minutes,stuck,keep,tried_via_tulimoa,reply_body,replied_at&deleted_at=is.null&status=eq.accepted&order=created_at.desc,id.asc'),
    readAll(env, 'listing_members', 'select=listing_id,user_id&order=listing_id.asc,user_id.asc'),
    readAll(env, 'listing_tools', 'select=listing_id,tool_count&order=listing_id.asc'),
  ]);
  const ids = new Set(listings.map((l) => l.id));
  const live = (rows: Row[]) => rows.filter((r) => ids.has(r.listing_id));
  const liveReviews = live(reviews);
  // „Helpful“ je Review: nur die Zahl, nie wer geklickt hat. Profile nur der Autoren, nur öffentliche mit Slug.
  const [likes, profiles] = await Promise.all([
    readIn(env, 'likes', 'target_id', liveReviews.map((r) => String(r.id)), 'select=target_id&target_type=eq.review&order=target_id.asc,user_id.asc'),
    readIn(env, 'profiles', 'id', liveReviews.map((r) => String(r.author_id ?? '')), 'select=id,slug,display_name,name&is_public=eq.true&slug=not.is.null&order=id.asc'),
  ]);
  const helpful: Record<string, number> = {};
  for (const l of likes) helpful[l.target_id] = (helpful[l.target_id] ?? 0) + 1;
  return {
    v: 1,
    fetchedAt,
    listings,
    scores: live(scores),
    checks: live(checks),
    runs: live(runs),
    reviews: liveReviews,
    members: live(members),
    tools: live(tools),
    profiles: profiles.map((p) => ({ id: p.id, slug: p.slug, display_name: p.display_name, name: p.name })),
    helpful,
  };
}

/** listing_scores mit der Markierung dirty_at, ohne sie, falls die Spalte fehlt (wie export-snapshot.mjs). */
async function readScores(env: ReadEnv): Promise<Row[]> {
  const cols = 'listing_id,model_version,total,pending,blocks,computed_at';
  try {
    return await readAll(env, 'listing_scores', `select=${cols},dirty_at&order=listing_id.asc,model_version.asc`);
  } catch (e) {
    if (!String((e as Error)?.message ?? e).includes('dirty_at')) throw e;
    return readAll(env, 'listing_scores', `select=${cols}&order=listing_id.asc,model_version.asc`);
  }
}

// ---------------------------------------------------------------- Zusammensetzen

/** Aus den Rohdaten die Listings, Reviews und den Suchtext, mit denselben Regeln wie die Seite. */
export function compose(raw: RawData): Catalog {
  const today = utcDay(new Date(raw.fetchedAt));
  const facts: Map<string, Facts> = factsFromRows(raw.checks);
  const stored = new Map<string, StoredScore>();
  for (const r of raw.scores) {
    const s = storedOf(r);
    if (s) stored.set(String(r.listing_id), s);
  }
  const tools = new Map(raw.tools.map((t) => [String(t.listing_id), t]));
  const membersOf = new Map<string, string[]>();
  for (const m of raw.members) membersOf.set(String(m.listing_id), [...(membersOf.get(String(m.listing_id)) ?? []), String(m.user_id)]);
  const runsOf = new Map<string, Row[]>();
  for (const r of raw.runs) runsOf.set(String(r.listing_id), [...(runsOf.get(String(r.listing_id)) ?? []), r]);
  const reviewsOf = new Map<string, Row[]>();
  for (const r of raw.reviews) reviewsOf.set(String(r.listing_id), [...(reviewsOf.get(String(r.listing_id)) ?? []), r]);
  const profiles = new Map(raw.profiles.filter((p) => p.slug).map((p) => [String(p.id), p]));

  const listings: PublicListing[] = [];
  const bySlug = new Map<string, PublicListing>();
  const reviewsBySlug = new Map<string, ReviewItem[]>();
  const runsBySlug = new Map<string, Row[]>();
  const haystack = new Map<string, string>();

  for (const row of raw.listings) {
    if (!row?.slug || !row?.id) continue;
    const id = String(row.id);
    const memberIds = membersOf.get(id) ?? [];
    const rows = reviewsOf.get(id) ?? [];
    // Regel aus toListing (data.ts): angenommen, nicht vom Gründer, nicht aus dem Team.
    const counts = (r: Row) => r.author_id !== row.owner_id && !memberIds.includes(r.author_id);
    const accepted = rows.filter(counts).length;
    const runs = runsOf.get(id) ?? [];
    const l = toPublicListing(row, { tool: tools.get(id), memberIds, facts: facts.get(id), stored: stored.get(id) ?? null, runs, accepted, today });
    listings.push(l);
    bySlug.set(l.slug, l);
    runsBySlug.set(l.slug, runs.filter((r) => r.kind !== 'site').sort((a, b) => String(b.finished_at ?? '').localeCompare(String(a.finished_at ?? ''))));
    reviewsBySlug.set(l.slug, rows.map((r): ReviewItem => {
      const p = r.author_id ? profiles.get(String(r.author_id)) : undefined;
      const name = p ? clean(p.display_name) || clean(p.name) || String(p.slug) : '';
      return {
        id: String(r.id),
        authorId: r.author_id ?? null,
        task: clean(r.task),
        minutes: REVIEW_MINUTES.includes(r.minutes) ? (r.minutes as ReviewMinutes) : null,
        stuck: clean(r.stuck) || null,
        keep: REVIEW_KEEP.includes(r.keep) ? (r.keep as ReviewKeep) : null,
        body: clean(r.body),
        createdAt: String(r.created_at),
        triedViaTulimoa: r.tried_via_tulimoa === true,
        helpful: raw.helpful[String(r.id)] ?? 0,
        reply: r.reply_body && r.replied_at ? { body: clean(r.reply_body), createdAt: String(r.replied_at) } : null,
        countsForScore: counts(r),
        author: p && /^[a-z0-9][a-z0-9-]*$/i.test(String(p.slug)) ? { name, profileUrl: `https://tulimoa.com/profile/${p.slug}` } : null,
      };
    }).sort((a, b) => b.createdAt.localeCompare(a.createdAt)));
    haystack.set(l.slug, [l.name, l.tagline, l.short, l.about, ...l.fit.features, l.fit.integrations ?? '', l.category.label].join(' \n ').toLowerCase());
  }
  return { fetchedAt: raw.fetchedAt, today, listings, bySlug, reviewsBySlug, runsBySlug, haystack };
}

// ---------------------------------------------------------------- Cache

let memo: { at: number; catalog: Catalog } | null = null;
let inflight: Promise<Catalog> | null = null;
/** Zeit des letzten fehlgeschlagenen Lesens. Danach gilt ein alter Stand noch RETRY_MS weiter, ohne neuen Versuch. */
let failedAt = 0;
const RETRY_MS = 30_000;

/** caches.default, wenn es ihn gibt (im Worker ja, in Node nein). */
function edgeCache(): Cache | null {
  try {
    const c = (globalThis as { caches?: { default?: Cache } }).caches?.default;
    return c ?? null;
  } catch {
    return null;
  }
}

const fresh = (at: number) => Date.now() - at < SNAPSHOT_TTL_SECONDS * 1000;

async function refresh(env: ReadEnv, ctx: Pick<ExecutionContext, 'waitUntil'> | null): Promise<Catalog> {
  const cache = edgeCache();
  const key = new Request(CACHE_KEY);
  let raw: RawData | null = null;
  if (cache) {
    try {
      const hit = await cache.match(key);
      if (hit) {
        const data = (await hit.json()) as RawData;
        if (data?.v === 1 && fresh(Date.parse(data.fetchedAt))) raw = data;
      }
    } catch {
      raw = null;
    }
  }
  if (!raw) {
    raw = await fetchRaw(env);
    if (cache) {
      const put = cache
        .put(key, new Response(JSON.stringify(raw), { headers: { 'Content-Type': 'application/json', 'Cache-Control': `public, max-age=${SNAPSHOT_TTL_SECONDS}` } }))
        .catch(() => undefined);
      if (ctx?.waitUntil) ctx.waitUntil(put);
    }
  }
  const catalog = compose(raw);
  memo = { at: Date.parse(raw.fetchedAt) || Date.now(), catalog };
  return catalog;
}

const WAIT_TIMEOUT = Symbol('wait timeout');

/** Wartet auf p, höchstens ms Millisekunden. Danach WAIT_TIMEOUT statt des Ergebnisses. Fehler von p gehen weiter. */
function waitFor<T>(p: Promise<T>, ms: number): Promise<T | typeof WAIT_TIMEOUT> {
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => resolve(WAIT_TIMEOUT), ms);
    p.then(
      (v) => { clearTimeout(t); resolve(v); },
      (e) => { clearTimeout(t); reject(e); },
    );
  });
}

/**
 * Der aktuelle Stand (höchstens etwa 300 Sekunden alt). Wirft nur, wenn weder ein frischer noch ein alter Stand da ist;
 * die Tools machen daraus busy:.
 */
export async function getCatalog(env: ReadEnv, ctx: Pick<ExecutionContext, 'waitUntil'> | null): Promise<Catalog> {
  if (memo && fresh(memo.at)) return memo.catalog;
  // Nach einem Fehler nicht bei jeder Anfrage neu lesen: der alte Stand gilt kurz weiter (schont die Datenbank).
  if (memo && Date.now() - failedAt < RETRY_MS) return memo.catalog;
  try {
    if (inflight) {
      // Ein anderer Aufruf liest schon: darauf warten, aber nicht ewig. Bricht Workers die fremde Anfrage ab, bliebe ihr
      // Abruf sonst offen; nach WAIT_MS liest diese Anfrage selbst. Ein Fehler des fremden Abrufs gilt auch hier.
      const got = await waitFor(inflight, WAIT_MS);
      return got === WAIT_TIMEOUT ? await refresh(env, ctx) : got;
    }
    const own = refresh(env, ctx);
    inflight = own;
    try {
      return await own;
    } finally {
      if (inflight === own) inflight = null;
    }
  } catch (e) {
    failedAt = Date.now();
    console.error('[read] catalog refresh failed', e instanceof Error ? e.message : String(e));
    if (memo) return memo.catalog;
    throw new Error('catalog unavailable');
  }
}

/** Nur für Tests: Speicher im Isolate leeren. */
export function resetCatalogMemo(): void {
  memo = null;
  inflight = null;
  failedAt = 0;
}
