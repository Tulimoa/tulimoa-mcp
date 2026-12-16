// Ausgaben der Lese-Tools aus einem Listing des Lese-Stands. Jede Funktion baut ihr Objekt Feld für Feld (Allowlist):
// owner_id, author_id, Team, view_count, ai_usage, Badge, mcp_verified und launch_paid kommen nie hinein, weil sie
// im Stand gar nicht oder nur intern stehen und hier nie gelesen werden. scripts/test-read.mjs prüft das zusätzlich.
import { BLOCKS, GROUPS, MAX, VERSION, ACTIVE, ACTIVE_ACTIONS, FOLLOW_FROM, CHANGES, REVIEW_ASK, type BlockKey } from './vendor/model';
import { CATEGORIES, CATEGORY_INDEX_FROM, categoryById } from './vendor/catalog';
import { ORDER_RULES } from './vendor/method';
import type { PublicListing, PromiseState } from './vendor/listing';
import type { Catalog, ReviewItem } from './snapshot';

type Row = Record<string, any>;

export const SITE = 'https://tulimoa.com';
export const METHOD_URL = `${SITE}/method`;
export const ROWS_URL = `${SITE}/method#rows`;
export const ORDER_URL = `${SITE}/method#order`;
export const tulimoaUrl = (slug: string) => `${SITE}/directory/${slug}`;
export const categoryUrl = (id: string) => `${SITE}/category/${id}`;

/** Nur http(s)-Adressen gehen hinaus (wie web() in Listing.astro). */
export const web = (u: string | null | undefined): string | null => (u && /^https?:\/\//i.test(u) ? u : null);
const cap = (s: string | null | undefined, n: number): string | null => (s ? (s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s) : null);
const r1 = (n: number) => Math.round(n * 10) / 10;

// ---------------------------------------------------------------- Score

export interface ScoreSummary { total: number | null; max: number; pending: number | null; shown: string }

export function scoreSummary(l: PublicListing): ScoreSummary {
  if (l.check === 'none') return { total: null, max: MAX, pending: null, shown: 'No score yet' };
  return { total: l.score.total, max: MAX, pending: l.score.pending, shown: l.score.total.toFixed(1) };
}

export type BlockOut = { label: string; got: number; max: number; pending: number };
export interface ScoreDetail {
  total: number;
  max: number;
  pending: number;
  version: string;
  computed_at: string | null;
  blocks: Record<BlockKey, BlockOut>;
}

/** Score wie auf der Seite: Summe, offene Punkte und Blöcke aus listing_scores. Null, solange nicht geprüft. */
export function scoreDetail(l: PublicListing): ScoreDetail | null {
  if (l.check === 'none') return null;
  const blocks = {} as Record<BlockKey, BlockOut>;
  for (const b of l.score.blocks) blocks[b.key] = { label: b.label, got: b.got, max: b.max, pending: b.pending };
  return { total: l.score.total, max: MAX, pending: l.score.pending, version: VERSION, computed_at: l.stored?.computedAt ?? null, blocks };
}

export interface LineOut {
  key: string; block: string; label: string; max: number; got: number; state: 'yes' | 'no' | 'pending';
  value: number | null; tier: string | null; found: string | null; source: string | null; checked_at: string | null; help: string;
}

export function linesOf(l: PublicListing): LineOut[] {
  return l.score.blocks.flatMap((b) => b.lines.map((x) => ({
    key: x.key,
    block: b.key,
    label: x.label,
    max: x.max,
    got: x.got,
    state: x.state,
    value: typeof x.value === 'number' && Number.isFinite(x.value) ? x.value : null,
    tier: x.tier ?? null,
    found: cap(x.found, 200),
    source: cap(x.source, 300),
    checked_at: x.checkedAt ?? null,
    help: x.help,
  })));
}

// ---------------------------------------------------------------- Versprechen

export interface PromiseSummary { state: PromiseState; minutes: number | null; text: string | null }
export interface PromiseDetail extends PromiseSummary { measured_seconds: number | null; path: string[]; tested_at: string | null; run_by: string | null }

export function promiseSummary(l: PublicListing): PromiseSummary {
  const p = l.promise;
  return p ? { state: p.state, minutes: p.minutes, text: p.text } : { state: 'missing', minutes: null, text: null };
}

export function promiseDetail(l: PublicListing): PromiseDetail {
  const p = l.promise;
  if (!p) return { state: 'missing', minutes: null, text: null, measured_seconds: null, path: [], tested_at: null, run_by: null };
  return { state: p.state, minutes: p.minutes, text: p.text, measured_seconds: p.measured, path: p.path ?? [], tested_at: p.testedAt, run_by: p.runBy };
}

export interface RunOut { kind: string; finished_at: string; kept: boolean; duration_seconds: number | null }

/** Läufe des Tests mit Urteil (kept ja oder nein), neueste zuerst, höchstens zehn. */
export function runsOf(runs: Row[]): RunOut[] {
  return runs
    .filter((r) => typeof r.kept === 'boolean' && r.finished_at && (r.kind === 'wow_agent' || r.kind === 'wow_hand'))
    .slice(0, 10)
    .map((r) => ({
      kind: String(r.kind),
      finished_at: String(r.finished_at),
      kept: r.kept === true,
      duration_seconds: r.duration_seconds === null || r.duration_seconds === undefined || !Number.isFinite(Number(r.duration_seconds)) ? null : Number(r.duration_seconds),
    }));
}

// ---------------------------------------------------------------- Listing

/** Eine Zeile für Listen (search_listings, top_listings) und für die Antworten der Schreib-Tools. */
export interface ListingSummary {
  slug: string;
  name: string;
  tagline: string;
  category: { id: string; label: string };
  pricing: { model: string | null; label: string };
  score: ScoreSummary;
  promise: PromiseSummary;
  agent: { label: string | null };
  accepted_reviews: number;
  checked_at: string | null;
  website: string | null;
  tulimoa_url: string;
}

export function summaryOf(l: PublicListing): ListingSummary {
  return {
    slug: l.slug,
    name: l.name,
    tagline: l.tagline,
    category: { id: l.category.id, label: l.category.label },
    pricing: { model: l.pricing.model, label: l.pricing.label },
    score: scoreSummary(l),
    promise: promiseSummary(l),
    agent: { label: l.agent.label },
    accepted_reviews: l.acceptedReviews,
    checked_at: l.checkedAt,
    website: web(l.url),
    tulimoa_url: tulimoaUrl(l.slug),
  };
}

export function detailOf(l: PublicListing) {
  return {
    slug: l.slug,
    name: l.name,
    tagline: l.tagline,
    about: l.about,
    ideal_for: l.fit.idealFor ? { subject: l.fit.idealFor.subject, text: l.fit.idealFor.text } : null,
    not_for: l.fit.notFor ? { subject: l.fit.notFor.subject, text: l.fit.notFor.text } : null,
    features: [...l.fit.features],
    use_cases: [...l.fit.useCases],
    integrations: l.fit.integrations,
    category: { id: l.category.id, label: l.category.label, url: categoryUrl(l.category.id) },
    country: l.country ? { code: l.country.code, label: l.country.label } : null,
    pricing: { model: l.pricing.model, label: l.pricing.label, line: l.pricing.line, detail: l.pricing.detail },
    details: l.details.map((d) => ({ label: d.label, value: d.value })),
    // Die Adresse des Gründers nur, wenn das Listing als MCP zählt (mcpOf), wie die MCP-Karte der Seite (Listing.astro
    // „isMcp && l.agent.mcpUrl“, seit 2026-12-16). Sagt der Prüfer „kein MCP-Server“, gibt es auch hier keine Adresse.
    agent: { label: l.agent.label, mcp_url: l.agent.label?.includes('MCP') ? web(l.agent.mcpUrl) : null, docs_url: web(l.agent.docsUrl), tool_count: l.agent.tools },
    links: { website: web(l.url), docs: web(l.agent.docsUrl), changelog: web(l.extra.changelogUrl) },
    logo_url: web(l.logo),
    score: scoreDetail(l),
    check_state: l.check,
    checked_at: l.checkedAt,
    promise: promiseDetail(l),
    activity: { last_active: l.activity.last, days: l.activity.days },
    latest_release: l.latestRelease,
    accepted_reviews: l.acceptedReviews,
    published_at: String(l.publishedAt ?? ''),
    changed_at: l.changedAt,
    tulimoa_url: tulimoaUrl(l.slug),
    method_url: METHOD_URL,
  };
}

// ---------------------------------------------------------------- Reviews

export function reviewOut(r: ReviewItem) {
  return {
    id: r.id,
    created_at: r.createdAt,
    task: r.task || null,
    minutes: r.minutes,
    stuck: r.stuck,
    keep: r.keep,
    body: r.body,
    tried_via_tulimoa: r.triedViaTulimoa,
    helpful: r.helpful,
    counts_for_score: r.countsForScore,
    author: r.author ? { name: r.author.name, profile_url: r.author.profileUrl } : null,
    reply: r.reply ? { body: r.reply.body, created_at: r.reply.createdAt } : null,
  };
}

// ---------------------------------------------------------------- Kategorien und Methode

export function categoriesOf(c: Catalog) {
  const counts = new Map<string, number>();
  for (const l of c.listings) counts.set(l.category.id, (counts.get(l.category.id) ?? 0) + 1);
  return CATEGORIES.map((cat) => {
    const count = counts.get(cat.id) ?? 0;
    return { id: cat.id, label: cat.label, intro: cat.intro, count, url: count > 0 ? categoryUrl(cat.id) : null, indexed: count >= CATEGORY_INDEX_FROM };
  });
}

export function categoryOut(id: string, c: Catalog) {
  const cat = categoryById(id);
  const count = c.listings.filter((l) => l.category.id === cat.id).length;
  return { id: cat.id, label: cat.label, intro: cat.intro, url: count > 0 ? categoryUrl(cat.id) : null };
}

export function methodOut() {
  return {
    version: VERSION,
    max: MAX,
    groups: GROUPS.map((g) => ({ key: g.key, label: g.label, max: g.max })),
    blocks: BLOCKS.map((b) => ({
      key: b.key,
      group: b.group,
      label: b.label,
      max: b.max,
      intro: b.intro,
      lines: b.lines.map((x) => ({
        key: x.key,
        label: x.label,
        points: x.points,
        kind: x.kind,
        help: x.help,
        unit: x.kind === 'tier' ? x.unit : null,
        tiers: x.kind === 'tier' ? x.tiers.map((t) => ({ limit: t.limit, points: t.points, label: t.label })) : null,
      })),
    })),
    follow_from: FOLLOW_FROM,
    active: { full_days: ACTIVE.fullDays, half_days: ACTIVE.halfDays },
    active_actions: [...ACTIVE_ACTIONS],
    order_rules: [...ORDER_RULES],
    review_ask: REVIEW_ASK,
    changes: CHANGES.map((c) => ({ version: c.version, date: c.date, text: c.text })),
    url: METHOD_URL,
  };
}

/** Die Methode als Markdown (Ressource tulimoa://method). */
export function methodMarkdown(): string {
  const m = methodOut();
  const out: string[] = [
    `# Tulimoa score, model ${m.version}`,
    '',
    `Every live listing has a score from 0 to ${m.max}. Pending points are not checked yet; they are not failed.`,
    '',
  ];
  for (const b of m.blocks) {
    out.push(`## ${b.label} (${b.max.toFixed(1)} points)`, '', b.intro, '');
    for (const x of b.lines) {
      out.push(`- ${x.label}: ${x.points.toFixed(1)}. ${x.help}`);
      for (const t of x.tiers ?? []) out.push(`  - ${t.label}: ${t.points.toFixed(1)}`);
    }
    out.push('');
  }
  out.push(`## Active`, '', `The founder counts as active for ${m.active.full_days} days after an action (full point) and up to ${m.active.half_days} days (half point). These count:`, '');
  for (const a of m.active_actions) out.push(`- ${a}`);
  out.push('', '## How lists are ordered', '');
  for (const r of m.order_rules) out.push(`- ${r}`);
  out.push('', `Method: ${m.url}`, '');
  return out.join('\n');
}

// ---------------------------------------------------------------- Vergleich

const orNot = (v: string | number | null | undefined) => (v === null || v === undefined || v === '' ? 'Not stated' : String(v));

export function compareOf(items: PublicListing[]) {
  const out = items.map((l) => {
    const s = scoreDetail(l);
    const p = promiseDetail(l);
    return {
      slug: l.slug,
      name: l.name,
      tulimoa_url: tulimoaUrl(l.slug),
      score: {
        total: s ? s.total : null,
        pending: s ? s.pending : null,
        shown: scoreSummary(l).shown,
        blocks: s ? Object.fromEntries(Object.entries(s.blocks).map(([k, b]) => [k, b.got])) as Record<BlockKey, number> : null,
      },
      promise: { state: p.state, minutes: p.minutes, measured_seconds: p.measured_seconds },
      pricing: { model: l.pricing.model, label: l.pricing.label },
      agent_label: l.agent.label,
      data: l.details.find((d) => d.label === 'Data')?.value ?? null,
      hq: l.country?.label ?? null,
      accepted_reviews: l.acceptedReviews,
      checked_at: l.checkedAt,
      activity_days: l.activity.days,
    };
  });
  const blockRow = (key: BlockKey) => {
    const b = BLOCKS.find((x) => x.key === key)!;
    return { label: `${b.label} (max ${b.max.toFixed(1)})`, values: out.map((i) => (i.score.blocks ? i.score.blocks[key].toFixed(1) : 'Not checked yet')) };
  };
  const promiseText = (i: (typeof out)[number]) =>
    i.promise.state === 'missing' ? 'No promise stated' : i.promise.state === 'pending' ? `${i.promise.minutes} min, not tested yet` : i.promise.state === 'kept' ? `${i.promise.minutes} min, kept` : `${i.promise.minutes} min, not kept in the last test`;
  const rows = [
    { label: 'Score (max 10)', values: out.map((i) => i.score.shown) },
    { label: 'Pending points', values: out.map((i) => (i.score.pending === null ? 'Not checked yet' : r1(i.score.pending).toFixed(1))) },
    ...(['wow', 'in', 'agent', 'trust', 'active', 'reviews'] as BlockKey[]).map(blockRow),
    { label: 'Promise', values: out.map(promiseText) },
    { label: 'Measured time', values: out.map((i) => (i.promise.measured_seconds === null ? 'Not measured' : `${Math.round(i.promise.measured_seconds)} s`)) },
    { label: 'Pricing', values: out.map((i) => i.pricing.label) },
    { label: 'Agent access', values: out.map((i) => orNot(i.agent_label)) },
    { label: 'Data', values: out.map((i) => orNot(i.data)) },
    { label: 'HQ', values: out.map((i) => orNot(i.hq)) },
    { label: 'Accepted reviews', values: out.map((i) => String(i.accepted_reviews)) },
    { label: 'Last checked', values: out.map((i) => orNot(i.checked_at)) },
    { label: 'Founder last active', values: out.map((i) => (i.activity_days === null ? 'No action yet' : `${i.activity_days} days ago`)) },
  ];
  return { items: out, rows };
}

/** Kurztext ohne Gedanken- und Halbgeviertstriche (Texte der Gründer können welche enthalten). */
export const plain = (s: string) => s.replace(/\s*[—–]\s*/g, ', ');
