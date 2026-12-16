// Vergleicht die Kopien in src/data/vendor mit ihren Quellen in tulimoa-astro-party, damit Seite und MCP-Server nicht
// auseinanderlaufen (Score-Modell, gespeicherter Score, Reihenfolge, Kategorien, Länder, Preise, Regeln, Prüfzeit,
// Listing-Regeln aus data.ts, siteKey, Reihenfolge-Text auf /method).
// Quelle: das Argument, sonst TULIMOA_ASTRO, sonst der Ordner tulimoa-astro-party neben diesem Repo. Code 1 bei einer
// Abweichung. Fehlt die Quelle, endet es lokal laut mit Code 2 (vorher still „übersprungen“ mit Code 0, Analyse
// 2026-12-16, Eintrag 70). Nur in CI (Variable CI gesetzt, kein Pfad angegeben) wird ausdrücklich übersprungen, mit
// Hinweis: Das Repo der Seite liegt dort nicht.
// Aufruf: node scripts/check-vendor.mjs [Pfad zu tulimoa-astro]
import { build } from 'esbuild';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { isDeepStrictEqual } from 'node:util';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const asked = process.argv[2] ?? process.env.TULIMOA_ASTRO ?? null;
const astro = resolve(asked ?? join(root, '..', 'tulimoa-astro-party'));
if (!existsSync(join(astro, 'src/lib/score/model.ts'))) {
  if (process.env.CI && !asked) {
    const note = 'check-vendor: in CI übersprungen, die Seite (tulimoa-astro) liegt hier nicht. Abgleich lokal vor jedem Deploy: npm run check:vendor';
    console.log(process.env.GITHUB_ACTIONS ? `::notice title=check-vendor::${note}` : note);
    process.exit(0);
  }
  console.error(`check-vendor: FEHLER, die Quelle fehlt: ${astro}`);
  console.error('Pfad zum Repo der Seite angeben: node scripts/check-vendor.mjs <Pfad> oder TULIMOA_ASTRO=<Pfad>.');
  process.exit(2);
}
const lib = join(astro, 'src/lib');
const vendor = join(root, 'src/data/vendor');
const git = (...a) => { try { return execFileSync('git', ['-C', astro, ...a], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim(); } catch { return null; } };
const commit = git('rev-parse', '--short', 'HEAD') ?? '?';
// Die Kopien folgen origin/main der Seite. Steht der Ordner woanders, kann eine Abweichung nur am Zweig liegen.
const main = git('rev-parse', '--short', 'origin/main');
if (main && main !== commit) console.warn(`check-vendor: Achtung, ${astro} steht auf ${commit}, origin/main ist ${main} (zuletzt geholt).`);

let failed = 0;
let passed = 0;
function check(cond, msg) {
  if (cond) { passed++; return; }
  failed++;
  console.error(`DRIFT ${msg}`);
}

// ---------------------------------------------------------------- 1. Ganze Kopien: Text gleich bis auf den Kopf

const FULL = [
  ['model.ts', 'score/model.ts'],
  ['order.ts', 'score/order.ts'],
  ['compute.ts', 'score/compute.ts', (s) => s.replace("from './model.ts'", "from './model'")],
  ['catalog.ts', 'catalog.ts'],
  ['every-row.ts', 'every-row.ts'],
  ['own-image.ts', 'own-image.ts'],
];
const body = (s) => s.split('\n').slice(4).join('\n');
for (const [mine, src, fix = (s) => s] of FULL) {
  const a = body(readFileSync(join(vendor, mine), 'utf8'));
  const b = fix(readFileSync(join(lib, src), 'utf8'));
  check(a === b, `${mine} differs from src/lib/${src}`);
}

// ---------------------------------------------------------------- 2. Werte und Verhalten (beide Fassungen gebündelt)

const dir = mkdtempSync(join(tmpdir(), 'tulimoa-vendor-'));
const q = (p) => JSON.stringify(p);
writeFileSync(join(dir, 'entry.ts'), [
  `export * as srcModel from ${q(join(lib, 'score/model.ts'))};`,
  `export * as srcOrder from ${q(join(lib, 'score/order.ts'))};`,
  `export * as srcStored from ${q(join(lib, 'score/stored.ts'))};`,
  `export * as srcCompute from ${q(join(lib, 'score/compute.ts'))};`,
  `export * as srcCatalog from ${q(join(lib, 'catalog.ts'))};`,
  `export * as srcRules from ${q(join(lib, 'rules.ts'))};`,
  `export * as srcChecks from ${q(join(lib, 'checks.ts'))};`,
  `export * as srcOffers from ${q(join(lib, 'offers.ts'))};`,
  `export * as srcFormat from ${q(join(lib, 'format.ts'))};`,
  `export * as srcSeo from ${q(join(lib, 'seo.ts'))};`,
  `export * as srcOwn from ${q(join(lib, 'own-image.ts'))};`,
  `export * as srcDates from ${q(join(lib, 'page-dates.ts'))};`,
  `export * as srcEvery from ${q(join(lib, 'every-row.ts'))};`,
  ...readdirSync(vendor).filter((f) => f.endsWith('.ts')).map((f) => `export * as v_${f.replace(/\W/g, '_')} from ${q(join(vendor, f))};`),
].join('\n'));
await build({ entryPoints: [join(dir, 'entry.ts')], bundle: true, format: 'esm', platform: 'neutral', outfile: join(dir, 'b.mjs'), logLevel: 'error', nodePaths: [join(root, 'node_modules')], mainFields: ['module', 'main'] });
const M = await import(pathToFileURL(join(dir, 'b.mjs')).href);
rmSync(dir, { recursive: true, force: true });
const V = (f) => M[`v_${f.replace(/\W/g, '_')}`];

const same = (label, a, b) => check(isDeepStrictEqual(a, b), `${label}: ${JSON.stringify(a)?.slice(0, 160)} vs ${JSON.stringify(b)?.slice(0, 160)}`);

for (const k of ['VERSION', 'CHANGES', 'REVIEW_ASK', 'FOLLOW_FROM', 'ACTIVE', 'ACTIVE_ACTIONS', 'REPLY_MAX', 'PROMISE_MAX_MINUTES', 'BLOCKS', 'GROUPS', 'MAX']) same(`model ${k}`, V('model.ts')[k], M.srcModel[k]);
for (const k of ['CATEGORIES', 'CATEGORY_INDEX_FROM', 'COUNTRIES', 'PRICING']) same(`catalog ${k}`, V('catalog.ts')[k], M.srcCatalog[k]);
for (const k of ['LISTED', 'NOT_LISTED']) same(`rules ${k}`, V('rules.ts')[k], M.srcRules[k]);
for (const k of ['REVIEW_DAYS', 'REVIEW_TIME', 'REVIEW_TIME_LONG']) same(`checks ${k}`, V('checks.ts')[k], M.srcChecks[k]);
same('offers launch', V('offers.ts').OFFERS.launch, M.srcOffers.OFFERS.launch);
same('offers usd', [0, 5, 19].map(V('offers.ts').usd), [0, 5, 19].map(M.srcOffers.usd));
same('every PAGE', V('every-row.ts').PAGE, M.srcEvery.PAGE);

// Reihenfolge: dieselbe Ordnung für viele Slugs und Samen.
const slugs = Array.from({ length: 60 }, (_, i) => `tool-${i}-${(i * 7919) % 97}`);
const scores = slugs.map((s, i) => ({ slug: s, score: i % 5 === 0 ? null : Math.round(((i * 37) % 100) / 10) / 1 }));
for (const seed of ['2026-12-15', '2026-12-16', '2027-01-01']) {
  const a = [...scores].sort(V('order.ts').byShownScore((x) => x.score, (x) => x.slug, seed)).map((x) => x.slug);
  const b = [...scores].sort(M.srcOrder.byShownScore((x) => x.score, (x) => x.slug, seed)).map((x) => x.slug);
  same(`order ${seed}`, a, b);
}

// Gespeicherter Score.
const blocks = { wow: { got: 0, max: 4, pending: 4 }, in: { got: 0.1, max: 1, pending: 0.9 }, agent: { got: 1, max: 1, pending: 0 }, trust: { got: 0.5, max: 1, pending: 0 }, active: { got: 1, max: 2, pending: 0 }, reviews: { got: 0, max: 1, pending: 0 } };
const rows = [
  { model_version: 'V1', total: 2.6, pending: 4.9, blocks, computed_at: '2026-12-15T03:30:45.47+00:00', dirty_at: null },
  { model_version: 'V1', total: '2.6', pending: '4.9', blocks, computed_at: '2026-12-15T03:30:45Z', dirty_at: '2026-12-15T04:00:00Z' },
  { model_version: 'V2', total: 2.6, pending: 4.9, blocks, computed_at: '2026-12-15T03:30:45Z' },
  { model_version: 'V1', total: 0, pending: 0, blocks: {}, computed_at: '1970-01-01T00:00:00Z' },
  { model_version: 'V1', total: 11, pending: 0, blocks, computed_at: '2026-12-15T03:30:45Z' },
  null,
];
for (const [i, r] of rows.entries()) same(`storedOf #${i}`, V('stored.ts').storedOf(r), M.srcStored.storedOf(r));
same('scoreDayOf', ['2026-12-14', '2026-12-16'].map((d) => V('stored.ts').scoreDayOf(V('stored.ts').storedOf(rows[0]), d)), ['2026-12-14', '2026-12-16'].map((d) => M.srcStored.scoreDayOf(M.srcStored.storedOf(rows[0]), d)));

// Rechnung des Scores für verschiedene Zeilen.
const factSets = [
  {},
  { 'wow.kept': { state: 'yes' }, 'wow.time': { state: 'yes', value: 140 }, 'in.no_card': { state: 'yes' }, 'agent.api_or_mcp': { state: 'yes', found: 'MCP server answers' }, 'active.checkin': { state: 'yes', value: 45 }, 'reviews.accepted': { state: 'yes', value: 3 } },
  { 'wow.kept': { state: 'no' }, 'wow.time': { state: 'yes', value: 30 }, 'trust.privacy': { state: 'pending' }, 'active.releases': { state: 'yes', value: 2 } },
];
for (const [i, facts] of factSets.entries()) {
  const a = V('compute.ts').computeScore({ facts });
  const b = M.srcCompute.computeScore({ facts });
  same(`computeScore #${i}`, a, b);
  same(`withStored #${i}`, V('stored.ts').withStored(a, V('stored.ts').storedOf(rows[0])), M.srcStored.withStored(b, M.srcStored.storedOf(rows[0])));
}

// Texte kürzen, Bilder, Daten.
const texts = [
  'AI virtual staging software for real estate agents, brokers and photographers who want listing photos that sell faster than ever before.',
  'Turn websites, scripts, materials and long documents into short videos with voice over and captions in many languages for social media.',
  'Short one.',
  'A tool (with a very long parenthetical remark that goes on and on without ever closing the bracket at all',
  'Social media scraper API, REST and webhooks for TikTok, Instagram, YouTube and more platforms used by 100,000+ developers.',
];
for (const [i, t] of texts.entries()) for (const n of [40, 60, 90]) same(`cutAt #${i}/${n}`, V('seo.ts').cutAt(t, n), M.srcSeo.cutAt(t, n));
const imgs = ['https://hqwubccvjdekjqsgozfa.supabase.co/storage/v1/object/public/logos/a.png', 'https://evil.example/logo.png', '/logo.svg', '//evil.example/x', 'data:image/png;base64,xx', 'https://tulimoa.com/x.png', null];
same('ownImage', imgs.map(V('own-image.ts').ownImage), imgs.map(M.srcOwn.ownImage));
same('day', ['2026-11-10', '2026-12-03T18:08:32+00:00', null].map(V('format.ts').day), ['2026-11-10', '2026-12-03T18:08:32+00:00', null].map(M.srcFormat.day));
same('addDays', V('format.ts').addDays('2026-12-31', 31), M.srcFormat.addDays('2026-12-31', 31));
const dates = ['2026-11-30', '2026-11-30T10:00:00.123+00:00', null, 'x', '2026-12-01'];
same('newest', V('page-dates.ts').newest(...dates), M.srcDates.newest(...dates));

// ---------------------------------------------------------------- 3. Teilkopien aus data.ts, loaders.ts und method.astro

const norm = (s) => s.split('\n').filter((l) => !/^\s*\/\//.test(l)).join('\n').replace(/^export\s+/gm, '').replace(/\s+/g, ' ').trim();
/** Eine Funktion (bis zur Zeile „}“) oder eine Konstante (bis zur Zeile mit „;“ am Ende) ab ihrer ersten Zeile. */
function extract(src, name) {
  const lines = src.split('\n');
  const start = lines.findIndex((l) => new RegExp(`^(?:export\\s+)?(?:const|function)\\s+${name}\\b`).test(l));
  if (start < 0) return null;
  const isFn = /^(?:export\s+)?function\s/.test(lines[start]);
  let end = start;
  if (isFn) { while (end < lines.length && !/^}\s*$/.test(lines[end])) end++; }
  else { while (end < lines.length && !/;\s*$/.test(lines[end])) end++; }
  return lines.slice(start, end + 1).join('\n');
}
const dataTs = readFileSync(join(lib, 'data.ts'), 'utf8');
const mineListing = readFileSync(join(vendor, 'listing.ts'), 'utf8');
for (const name of ['clean', 'taglineFrom', 'block', 'unmark', 'lines', 'DATA_REGION', 'MODEL_SOURCE', 'teamSize', 'daysBetween', 'factsFromRows', 'derivedFacts', 'mcpOf', 'RUN_BY', 'realPromise']) {
  const a = extract(mineListing, name);
  const b = extract(dataTs, name);
  check(!!a && !!b && norm(a) === norm(b).replace(' = refDay()', ''), `data.ts ${name} differs from vendor/listing.ts`);
}
// Regeln aus toListing: diese Anweisungen stehen in beiden Dateien wörtlich. Seit 2026-12-16 entscheidet mcpOf über
// „MCP“ (Prüfer vor Angabe des Gründers), vorher setzte nur ein Fund des Prüfers hasMcp auf true.
const RULES = [
  "let hasMcp = !!row.mcp_server_url || !!row.mcp;",
  "const tagline = fixedTagline || taglineFrom(short);",
  "hasMcp = mcpOf(checks, hasMcp);",
  "hasApi = interfaces.includes('api') || checks['agent.both']?.state === 'yes' || (checks['agent.api_or_mcp']?.state === 'yes' && !hasMcp);",
  "checkedAt = own ? Object.values(own).reduce<string | null>((max, f) => (f?.checkedAt && (!max || f.checkedAt > max) ? f.checkedAt : max), null) : null;",
  "activity = { last: lastActive ? lastActive.slice(0, 10) : null, days: lastActive ? Math.max(0, daysBetween(lastActive, src.today)) : null };",
  "!own ? 'none' : row.checker_blocked ? 'blocked' : 'checked';",
  "const latestRelease = checks['active.releases']?.state === 'yes' ? (checks['active.releases'].found?.match(/latest (\\d{4}-\\d{2}-\\d{2})/)?.[1] ?? null) : null;",
  "about: clean(block(row, 'long_description')?.content) || short,",
  "pricing: { model, label: price?.label ?? 'Not stated', line: price?.line ?? 'Pricing not stated', detail: clean(row.pricing_detail) || null, free: !!price?.free },",
  "details: details.filter((d): d is { label: string; value: string } => !!d.value),",
  "idealFor: ideal ? { subject: clean(ideal.subject), text: clean(ideal.content) } : null,",
  "notFor: not ? { subject: clean(not.subject), text: clean(not.content) } : null,",
  "features: lines(block(row, 'key_features')?.content),",
  "useCases: lines(block(row, 'use_cases')?.content),",
  "integrations: clean(block(row, 'integrations')?.content).replace(/\\.$/, '') || null,",
  "mcpUrl: row.mcp_server_url || null,",
  "docsUrl: row.docs_url || row.mcp_docs_url || null,",
  "tools: tool?.tool_count ?? null,",
  "label: hasMcp && hasApi ? 'MCP and API' : hasMcp ? 'MCP' : hasApi ? 'API' : null,",
  "logo: ownImage(row.logo_url),",
  "? [ACTIVE.fullDays, ACTIVE.halfDays].map((d) => addDays(lastActiveAt, d + 1)).filter((d) => d <= src.today)",
  "const changedAt = newest(row.published_at, checkedAt, promise?.finishedAt, lastActiveAt, row.content_updated_at, ...turns)",
  "r.authorId !== row.owner_id && !memberIds.includes(r.authorId)",
  "export const byScore = byShownScore<Listing>((l) => (l.check === 'none' ? null : l.score.total), (l) => l.slug, ORDER_SEED);",
  "items.filter((l) => l.check === 'checked' && l.score.total > 0).sort(byScore).slice(0, n);",
];
const flat = (s) => s.replace(/\s+/g, ' ');
const MCP_SIDE = {
  "r.authorId !== row.owner_id && !memberIds.includes(r.authorId)": [join(root, 'src/data/snapshot.ts'), "r.author_id !== row.owner_id && !memberIds.includes(r.author_id)"],
  "export const byScore = byShownScore<Listing>((l) => (l.check === 'none' ? null : l.score.total), (l) => l.slug, ORDER_SEED);": [join(vendor, 'listing.ts'), "export const shownScore = (l: PublicListing): number | null => (l.check === 'none' ? null : l.score.total);"],
  "items.filter((l) => l.check === 'checked' && l.score.total > 0).sort(byScore).slice(0, n);": [join(root, 'src/tools/read/search.ts'), 'l.check === "checked" && l.score.total > 0'],
};
for (const rule of RULES) {
  check(flat(dataTs).includes(flat(rule)), `data.ts no longer has: ${rule}`);
  const [file, text] = MCP_SIDE[rule] ?? [join(vendor, 'listing.ts'), rule];
  check(flat(readFileSync(file, 'utf8')).includes(flat(text)), `MCP side lacks: ${text}`);
}
const detailsOf = (s) => { const m = /const details: \{ label: string; value: string \| null \}\[\] = \[[\s\S]*?\n  \];/.exec(s); return m ? flat(m[0]) : null; };
check(!!detailsOf(dataTs) && detailsOf(dataTs) === detailsOf(mineListing), 'details rows of toListing differ');

// siteKey
const loaders = readFileSync(join(lib, 'mail/loaders.ts'), 'utf8');
const sk = (s) => { const x = extract(s, 'siteKey'); return x ? norm(x) : null; };
check(!!sk(loaders) && sk(loaders) === sk(readFileSync(join(vendor, 'site-key.ts'), 'utf8')), 'siteKey differs from mail/loaders.ts');

// Reihenfolge-Text auf /method#order
const method = readFileSync(join(astro, 'src/pages/method.astro'), 'utf8');
const order = /<section[^>]*id="order"[\s\S]*?<\/section>/.exec(method)?.[0] ?? '';
const orderText = flat(order.replace(/\{\/\*[\s\S]*?\*\/\}/g, '').replace(/<[^>]+>/g, ' ')).replace(/ ([.,])/g, '$1');
for (const r of V('method.ts').ORDER_RULES) check(orderText.includes(r), `method.astro #order lacks: ${r}`);

console.log(`check-vendor: ${passed} gleich, ${failed} abweichend (${basename(astro)} ${commit}).`);
process.exit(failed ? 1 : 0);
