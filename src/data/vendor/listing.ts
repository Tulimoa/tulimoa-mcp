// Teilkopie aus tulimoa-astro-party/src/lib/data.ts und src/lib/types.ts (Commit 27d0cae), Stand 2026-12-15; mcpOf und
// die Zeile „hasMcp = mcpOf(checks, hasMcp)“ in toPublicListing Stand 2026-12-16 (Zweig feat/seoparty-round2 der Seite:
// MCP zählt nach dem Prüfer, die Angabe des Gründers nur, solange die Zeile offen ist).
// Unverändert übernommen: clean, taglineFrom, block, unmark, lines, DATA_REGION, MODEL_SOURCE, teamSize, daysBetween,
// factsFromRows, derivedFacts (nur ohne den Standardwert refDay(), der am Lese-Export hängt), mcpOf, RUN_BY, realPromise,
// dazu PromiseState und ListingPromise aus types.ts.
// toPublicListing ist der Zweig ohne Beispielwerte von toListing (data.ts Zeilen 266 bis 429), gekürzt auf das, was der
// MCP-Server zeigt: kein Badge, kein Launch-Paket, kein rel, keine Speicherungen, keine Beispielwerte. Die Regeln selbst
// (Agent, Details, Fit, Prüfstand, Aktivität, changedAt) stehen Wort für Wort wie dort; scripts/check-vendor.mjs vergleicht
// sie Zeile für Zeile. Die angenommenen Reviews ohne Gründer und Team zählt der Aufrufer (src/data/snapshot.ts) mit
// derselben Regel wie toListing und gibt die Zahl als accepted mit.
// Hier nicht von Hand ändern: dort ändern und neu kopieren.
import { computeScore, type Fact, type Facts, type ScoreResult } from './compute';
import { ACTIVE } from './model';
import { scoreDayOf, withStored, type StoredScore } from './stored';
import { categoryById, countryByCode, PRICING, type PricingModel } from './catalog';
import { day, addDays } from './format';
import { cutAt } from './seo';
import { newest } from './page-dates';
import { ownImage } from './own-image';

type Row = Record<string, any>;

// ---------------------------------------------------------------- types.ts

export type PromiseState = 'missing' | 'pending' | 'kept' | 'retry';

export interface ListingPromise {
  text: string;
  minutes: number;
  state: PromiseState;
  /** Der Weg zum Ergebnis, höchstens vier Sätze. Nur bei kept. */
  path: string[] | null;
  /** Gemessene Zeit in Sekunden. Nur bei kept. */
  measured: number | null;
  testedAt: string | null;
  /**
   * Volle Zeit (ISO) des Laufs, der entschieden hat. Für lastmod der Sitemap (lib/data.ts changedAt), testedAt ist nur
   * der Tag. Optional, weil die Beispielwerte der Entwurfsansicht (data/sample.ts) keinen Lauf haben.
   */
  finishedAt?: string | null;
  runBy: string | null;
  /** Geprüft aus der Bildschirmaufnahme des Gründers (Lauf mit tool 'video'), nicht von uns selbst ausgeführt. */
  byVideo?: boolean;
}

// ---------------------------------------------------------------- data.ts, Hilfen

export const clean = (s: unknown): string => (typeof s === 'string' ? s.replace(/\s+/g, ' ').trim() : '');

/**
 * Kurzzeile aus der Beschreibung (Kopf der Seite und Karten, wenn der Gründer keine eigene geschrieben hat): der erste
 * Satz, höchstens 90 Zeichen. Ist er länger, endet sie an einer Satzteilgrenze (lib/seo.ts cutAt) ohne „…“, wenn davon
 * mindestens fünf Wörter und 45 Zeichen bleiben. Nur sonst wird nach einem Wort gekürzt und „…“ gesetzt (2026-12-03).
 */
export function taglineFrom(text: string): string {
  const t = clean(text);
  const first = t.match(/^.*?[.!?](?=\s|$)/)?.[0] ?? t;
  if (first.length <= 90) return first;
  const part = cutAt(first, 90);
  if (part.split(/\s+/).length >= 5 && part.length >= 45) return part;
  const cut = first.slice(0, 89);
  return `${cut.slice(0, cut.lastIndexOf(' ')).replace(/[,;:\s]+$/, '')}…`;
}

export const block = (row: Row, type: string) => (Array.isArray(row.content_blocks) ? row.content_blocks : []).find((b: Row) => b?.type === type);
// Listenzeichen am Zeilenanfang («- », «* », «• », «1. ») fallen nur in der Anzeige weg, die Liste setzt
// ihr eigenes Zeichen. Der Text des Gründers in der Datenbank bleibt, wie er ist. Gilt für alle Listings.
const unmark = (s: string) => s.replace(/^(?:[-*•·]+|\d{1,2}[.)])\s+/, '');
export const lines = (s: unknown) => (typeof s === 'string' ? s.split('\n').map(clean).map(unmark).filter(Boolean) : []);

export const DATA_REGION: Record<string, string> = { eu: 'In the EU', 'eu-option': 'EU hosting available', 'non-eu': 'Outside the EU' };
export const MODEL_SOURCE: Record<string, string> = { own: 'Own model', provider: 'Models from a provider', none: 'No model of its own' };
const teamSize = (t: string | null) => (!t ? null : t === '1' ? '1 person' : `${t} people`);

// ---------------------------------------------------------------- data.ts, Prüfdaten

export const daysBetween = (from: string, to: string) =>
  Math.floor((Date.parse(`${to.slice(0, 10)}T00:00:00Z`) - Date.parse(`${from.slice(0, 10)}T00:00:00Z`)) / 864e5);

/** Zeilen aus listing_checks je Listing zu Tatsachen. Auch für den Live-Wert im Dashboard (lib/live-score.ts). */
export function factsFromRows(rows: Row[]): Map<string, Facts> {
  const m = new Map<string, Facts>();
  for (const c of rows) {
    const facts = m.get(c.listing_id) ?? {};
    const fact: Fact = { state: c.state, checkedAt: c.checked_at };
    if (c.value !== null && c.value !== undefined) fact.value = Number(c.value);
    if (c.found) fact.found = clean(c.found);
    if (c.source) fact.source = c.source;
    facts[c.line_key] = fact;
    m.set(c.listing_id, facts);
  }
  return m;
}

/**
 * Die zwei Zeilen, die nie gespeichert werden (Daten-Plan 4.2), weil sie am Tag des Rechnens hängen:
 * „Founder active“ aus der letzten Handlung des Gründers, „Reviews“ aus den angenommenen Reviews
 * ohne Gründer und Team.
 */
export function derivedFacts(lastActiveAt: string | null, accepted: number, today: string): Facts {
  const idle = lastActiveAt ? Math.max(0, daysBetween(lastActiveAt, today)) : null;
  return {
    'active.checkin': idle === null
      ? { state: 'no', found: 'No action by the founder on Tulimoa yet.', checkedAt: today }
      : { state: idle <= ACTIVE.halfDays ? 'yes' : 'no', value: idle, found: `Last active on ${day(lastActiveAt)}.`, checkedAt: today },
    'reviews.accepted': accepted
      ? { state: 'yes', value: accepted, checkedAt: today }
      : { state: 'no', value: 0, found: 'No accepted review yet.', checkedAt: today },
  };
}

/**
 * Hat das Tool einen MCP-Server? Hat der Prüfer die Frage beantwortet, entscheidet sein Ergebnis. Die Angabe des
 * Gründers (mcp_server_url oder mcp) zählt nur, solange sie offen ist (Fehler 2026-12-16: /mcp-servers sagte „Each one
 * is checked by Tulimoa“ und zählte asomaster, contextswitch-mcp und meepo allein nach der Angabe des Gründers, ihre
 * Seiten zeigten „No public API and no MCP server found.“).
 * Beide Schreiber der Zeilen (lib/check/site-scan.ts im Prüfer, scripts/go-facts.mjs) setzen agent.api_or_mcp mit
 * Vorrang für den MCP-Server:
 *   - yes mit „MCP server answers …“: Der Prüfer hat einen MCP-Server erreicht. Ein anderer Fund bei yes („API
 *     documented, … answers“) heißt: nur eine API, kein MCP-Server hat geantwortet.
 *   - no („No public API and no MCP server found.“): keins von beiden.
 *   - pending: Ist nur noch die API offen, verneint agent.both den MCP-Server ausdrücklich („API documented, no MCP
 *     server answers.“, „API documented, no MCP address found.“, im Lauf „Neither found.“). Sonst ist die Frage offen:
 *     Seite nicht lesbar, robots.txt, Seite erst im Browser gebaut, oder eine MCP-Adresse gefunden und noch nicht
 *     angesprochen.
 * Gleiche Regel gilt für Liste, Karten, /mcp-servers, Sitemap und llms.txt, die alle agent.label lesen.
 */
export function mcpOf(facts: Facts | undefined, founder: boolean): boolean {
  const api = facts?.['agent.api_or_mcp'];
  if (api?.state === 'yes') return /^MCP server/i.test(api.found ?? '');
  if (api?.state === 'no') return false;
  const both = facts?.['agent.both'];
  if (both?.state === 'no' && /\bno MCP (?:server|address)\b|^Neither found/i.test(both.found ?? '')) return false;
  return founder;
}

const RUN_BY: Record<string, string> = { mcp: 'over MCP', api: 'over the API', browser: 'in a browser', app: 'in the app' };

/**
 * Das Versprechen des Gründers und der Stand des Tests. Getestet ist es erst mit einem Lauf der Art
 * wow_agent oder wow_hand, der ein Urteil trägt (kept). Die Läufe der Art site lesen nur die Seite.
 */
export function realPromise(row: Row, runs: Row[]): ListingPromise | null {
  const text = clean(row.promise_text);
  const minutes = Number(row.promise_minutes);
  if (!text || !minutes) return null;
  const tests = runs
    .filter((r) => r.kind !== 'site' && typeof r.kept === 'boolean' && r.finished_at)
    .sort((a, b) => String(b.finished_at).localeCompare(String(a.finished_at)));
  const run = tests.find((r) => r.kept) ?? tests[0];
  if (!run) return { text, minutes, state: 'pending', path: null, measured: null, testedAt: null, finishedAt: null, runBy: null };
  const kept = run.kept === true;
  const way = RUN_BY[run.test_class] ?? '';
  return {
    text,
    minutes,
    state: kept ? 'kept' : 'retry',
    // Ein Satz endet an . ! ? mit Leerzeichen danach. Vorher teilte jeder Punkt, auch in Adressen (GeoPageScore 2026-12-02:
    // „https://tulimoa.“ und „com.“ als zwei Schritte).
    path: kept && clean(run.path_summary) ? clean(run.path_summary).split(/(?<=[.!?])\s+/).map((s) => s.trim()).filter(Boolean).slice(0, 4) : null,
    measured: kept && run.duration_seconds !== null ? Number(run.duration_seconds) : null,
    testedAt: String(run.finished_at).slice(0, 10),
    // Die volle Zeit für lastmod der Sitemap (changedAt): Mit dem Urteil ändert sich die Seite.
    finishedAt: String(run.finished_at),
    // tool 'video' (supabase/sql/video_test_2026_12_02.sql): Florian hat die Bildschirmaufnahme des Gründers angesehen
    // und die Zeit darin gemessen. Ehrlich so benennen, nicht als Test von Hand.
    runBy: run.tool === 'video' ? 'From the founder’s screen recording'
      : `${run.kind === 'wow_hand' ? 'Run by hand' : 'Run by an agent'}${way ? ` ${way}` : ''}`,
    ...(run.tool === 'video' ? { byVideo: true } : {}),
  };
}

// ---------------------------------------------------------------- data.ts, toListing ohne Beispielwerte

/** Was zu einer Zeile aus public_listings gehört, damit daraus ein Listing wird (wie ListingSource in data.ts). */
export interface ListingSource {
  /** Zeile aus listing_tools, wenn es eine gibt. */
  tool?: Row;
  /** Konten im Team (listing_members). */
  memberIds: string[];
  /** Gespeicherte Prüfzeilen (listing_checks). Ohne Zeilen gilt das Listing als noch nicht geprüft. */
  facts?: Facts;
  /** Gespeicherter Score (listing_scores, storedOf). */
  stored?: StoredScore | null;
  /** Läufe dieses Listings (public_listing_check_runs). */
  runs: Row[];
  /** Angenommene Reviews dieses Listings ohne Gründer und Team (Regel aus toListing, gezählt in snapshot.ts). */
  accepted: number;
  /** Stichtag für alles, was in Tagen zählt (YYYY-MM-DD). Im MCP-Server der Tag des Lesens aus der Datenbank. */
  today: string;
}

/** Das Listing, wie die Seite /directory/<slug> es zeigt, ohne die Teile, die der MCP-Server nie ausgibt. */
export interface PublicListing {
  id: string;
  slug: string;
  name: string;
  url: string;
  logo: string | null;
  tagline: string;
  ownTagline: boolean;
  short: string;
  about: string;
  category: { id: string; label: string };
  country: { code: string; label: string } | null;
  pricing: { model: PricingModel | null; label: string; line: string; detail: string | null; free: boolean };
  details: { label: string; value: string }[];
  fit: {
    idealFor: { subject: string; text: string } | null;
    notFor: { subject: string; text: string } | null;
    features: string[];
    useCases: string[];
    integrations: string | null;
  };
  agent: { mcpUrl: string | null; docsUrl: string | null; tools: number | null; label: string | null };
  /** Nur intern (Reviews von Gründer und Team zählen nicht). Nie ausgeben. */
  ownerId: string | null;
  /** Nur intern. Nie ausgeben. */
  memberIds: string[];
  publishedAt: string;
  changedAt: string;
  promise: ListingPromise | null;
  checks: Facts;
  /** Angezeigt: Summe, offene Punkte und Blöcke aus listing_scores, Zeilen gerechnet (withStored). */
  score: ScoreResult;
  /** Der gespeicherte Wert allein, null ohne gültige Zeile in listing_scores. */
  stored: StoredScore | null;
  checkedAt: string | null;
  check: 'checked' | 'blocked' | 'none';
  latestRelease: string | null;
  acceptedReviews: number;
  activity: { last: string | null; days: number | null };
  /** Zusatz des MCP-Servers (nicht in data.ts): Rohwerte für Filter und Links. */
  extra: { changelogUrl: string | null; dataInEu: boolean; hqInEu: boolean };
}

export function toPublicListing(row: Row, src: ListingSource): PublicListing {
  const slug: string = row.slug;
  const category = categoryById(row.category);
  const country = countryByCode(row.country);
  const model = (row.pricing_model ?? null) as PricingModel | null;
  const price = model ? PRICING[model] : null;
  const short = clean(row.short_description);
  const interfaces: string[] = Array.isArray(row.agent_interfaces) ? row.agent_interfaces : [];
  let hasMcp = !!row.mcp_server_url || !!row.mcp;
  const tool = src.tool;
  const memberIds = src.memberIds;
  // Die Kurzzeile des Gründers geht vor. Sonst gilt für alle dieselbe Regel: der erste Satz der Beschreibung.
  const fixedTagline = clean(row.tagline);
  const tagline = fixedTagline || taglineFrom(short);

  // Stand der Datenbank: die gespeicherten Zeilen, dazu die zwei abgeleiteten. Stichtag der abgeleiteten ist der Tag
  // des gespeicherten Scores (Plan P6, gleich wie der Prüfer gerechnet hat), ohne ihn der Tag des Lesens.
  const own = src.facts;
  const lastActive: string | null = row.last_active_at ?? null;
  const checks: Facts = { ...(own ?? {}), ...derivedFacts(lastActive, src.accepted, scoreDayOf(src.stored ?? null, src.today)) };
  // Ein MCP-Server, den der Prüfer gefunden hat, ist ein MCP-Server, auch ohne gespeicherte Adresse. Seit 2026-12-16
  // gilt auch umgekehrt: Sagt der Prüfer, dass kein MCP-Server antwortet, steht kein „MCP“ da, egal was der Gründer
  // angab (mcpOf). agent.mcpUrl bleibt die Adresse des Gründers.
  hasMcp = mcpOf(checks, hasMcp);
  // Eine Doku-Adresse allein ist noch keine API: Es zählt, was die Prüfung gefunden hat, oder die Angabe des Gründers.
  const hasApi = interfaces.includes('api') || checks['agent.both']?.state === 'yes' || (checks['agent.api_or_mcp']?.state === 'yes' && !hasMcp);
  const promise = realPromise(row, src.runs);
  const checkedAt = own ? Object.values(own).reduce<string | null>((max, f) => (f?.checkedAt && (!max || f.checkedAt > max) ? f.checkedAt : max), null) : null;
  const activity = { last: lastActive ? lastActive.slice(0, 10) : null, days: lastActive ? Math.max(0, daysBetween(lastActive, src.today)) : null };
  const check: PublicListing['check'] = !own ? 'none' : row.checker_blocked ? 'blocked' : 'checked';
  const computed = computeScore({ facts: checks });
  const score = withStored(computed, src.stored ?? null);
  // Tag des jüngsten Changelog-Eintrags. Der Prüfer schreibt ihn in den Fund der Zeile („latest 2026-11-14“).
  const latestRelease = checks['active.releases']?.state === 'yes' ? (checks['active.releases'].found?.match(/latest (\d{4}-\d{2}-\d{2})/)?.[1] ?? null) : null;
  const ideal = block(row, 'ideal_for');
  const not = block(row, 'not_for');
  const details: { label: string; value: string | null }[] = [
    { label: 'Category', value: category.label },
    { label: 'HQ', value: country?.label ?? null },
    { label: 'Founded', value: row.founded_year ? String(row.founded_year) : null },
    { label: 'Pricing', value: price?.label ?? null },
    { label: 'Team size', value: teamSize(row.team_size) },
    { label: 'Data', value: DATA_REGION[row.data_region] ?? (row.eu_hosted ? 'In the EU' : null) },
    { label: 'AI models', value: MODEL_SOURCE[row.model_source] ?? null },
    { label: 'Trains on customer data', value: row.trains_on_customer_data === 'no' ? 'No' : row.trains_on_customer_data === 'yes' ? 'Yes' : null },
    { label: 'Open source', value: row.open_source ? 'Yes' : null },
    { label: 'Funding', value: row.funding_stage === 'bootstrapped' ? 'Bootstrapped' : clean(row.funding_stage) || null },
  ];

  // Letzte sichtbare Änderung der Seite (wie lastmod der Sitemap): Veröffentlichung, jüngste Prüfzeile, Urteil des Tests,
  // letzte Handlung des Gründers, freigegebene Textänderung und die Tage, an denen der Aktiv-Punkt sich halbiert oder wegfällt.
  const lastActiveAt: string | null = row.last_active_at ?? null;
  const turns = lastActiveAt
    ? [ACTIVE.fullDays, ACTIVE.halfDays].map((d) => addDays(lastActiveAt, d + 1)).filter((d) => d <= src.today)
    : [];
  const changedAt = newest(row.published_at, checkedAt, promise?.finishedAt, lastActiveAt, row.content_updated_at, ...turns)
    ?? String(row.published_at ?? src.today);

  return {
    id: row.id,
    slug,
    name: clean(row.name),
    url: row.url,
    // Nur aus dem eigenen Speicher (Befund G307): ein Logo auf der Seite des Tools bekäme die IP jedes Besuchers.
    logo: ownImage(row.logo_url),
    tagline,
    ownTagline: !!clean(row.tagline),
    short,
    about: clean(block(row, 'long_description')?.content) || short,
    category: { id: category.id, label: category.label },
    country: country && { code: country.code, label: country.label },
    pricing: { model, label: price?.label ?? 'Not stated', line: price?.line ?? 'Pricing not stated', detail: clean(row.pricing_detail) || null, free: !!price?.free },
    details: details.filter((d): d is { label: string; value: string } => !!d.value),
    fit: {
      idealFor: ideal ? { subject: clean(ideal.subject), text: clean(ideal.content) } : null,
      notFor: not ? { subject: clean(not.subject), text: clean(not.content) } : null,
      features: lines(block(row, 'key_features')?.content),
      useCases: lines(block(row, 'use_cases')?.content),
      integrations: clean(block(row, 'integrations')?.content).replace(/\.$/, '') || null,
    },
    agent: {
      mcpUrl: row.mcp_server_url || null,
      docsUrl: row.docs_url || row.mcp_docs_url || null,
      tools: tool?.tool_count ?? null,
      label: hasMcp && hasApi ? 'MCP and API' : hasMcp ? 'MCP' : hasApi ? 'API' : null,
    },
    ownerId: row.owner_id ?? null,
    memberIds,
    publishedAt: row.published_at,
    changedAt,
    promise,
    checks,
    score,
    stored: src.stored ?? null,
    checkedAt,
    check,
    latestRelease,
    acceptedReviews: src.accepted,
    activity,
    // Zusatz MCP: Daten in der EU wie die Zeile „Data“ (eu, eu-option oder eu_hosted), Sitz in der EU nach der Länderliste.
    extra: {
      changelogUrl: clean(row.changelog_url) || null,
      dataInEu: row.data_region === 'eu' || row.data_region === 'eu-option' || (!DATA_REGION[row.data_region] && row.eu_hosted === true),
      hqInEu: !!country?.inEu,
    },
  };
}

/** Zusatz MCP: Score ohne Prüfung zum Vergleich (wie byScore in data.ts: check 'none' zählt als kein Wert). */
export const shownScore = (l: PublicListing): number | null => (l.check === 'none' ? null : l.score.total);

export type { ScoreResult };
