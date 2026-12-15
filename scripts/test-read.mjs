// Test der Lese-Tools gegen die Live-Datenbank, nur lesend (GET mit dem Anon-Schlüssel aus wrangler.jsonc).
// Baut src/data und src/tools/read mit esbuild in eine Datei, ruft die Tools über einen nachgebauten Server direkt auf
// und prüft:
//   - mehr als 100 live Listings, alle Tabellen über 1000 Zeilen vollständig (Seitenweise-Lesen, auch mit Attrappe),
//   - für 10 zufällige Slugs: score.total gleich listing_scores.total (direkt gelesen),
//   - die ersten 10 von search_listings in der Reihenfolge nach Score (gleicher Samen),
//   - kein verbotenes Feld und keine owner_id oder author_id in irgendeiner Ausgabe, kein Gedankenstrich im Text,
//   - feste Fehler (not_found:, invalid_input:) und Eingabe- und Ausgabe-Schemas.
// Aufruf: node scripts/test-read.mjs
import { build } from 'esbuild';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const wrangler = readFileSync(join(root, 'wrangler.jsonc'), 'utf8');
const pick = (k) => new RegExp(`"${k}"\\s*:\\s*"([^"]+)"`).exec(wrangler)?.[1];
const env = { SUPABASE_URL: process.env.SUPABASE_URL ?? pick('SUPABASE_URL'), SUPABASE_ANON_KEY: process.env.SUPABASE_ANON_KEY ?? pick('SUPABASE_ANON_KEY') };
if (!env.SUPABASE_URL || !env.SUPABASE_ANON_KEY) {
  console.error('SUPABASE_URL oder SUPABASE_ANON_KEY fehlt (wrangler.jsonc vars).');
  process.exit(1);
}

// ---------------------------------------------------------------- Bündeln

const dir = mkdtempSync(join(tmpdir(), 'tulimoa-read-test-'));
const entry = join(dir, 'entry.ts');
const out = join(dir, 'bundle.mjs');
const { writeFileSync } = await import('node:fs');
writeFileSync(entry, [
  `export * from ${JSON.stringify(join(root, 'src/data/index.ts'))};`,
  `export { fetchRaw, compose } from ${JSON.stringify(join(root, 'src/data/snapshot.ts'))};`,
  `export { readAll } from ${JSON.stringify(join(root, 'src/data/rest.ts'))};`,
  `export { byShownScore, utcDay } from ${JSON.stringify(join(root, 'src/data/vendor/order.ts'))};`,
  `export { registerReadTools, registerReadResources, READ_TOOL_NAMES } from ${JSON.stringify(join(root, 'src/tools/read/index.ts'))};`,
].join('\n'));
await build({ entryPoints: [entry], bundle: true, format: 'esm', platform: 'neutral', outfile: out, logLevel: 'error', nodePaths: [join(root, 'node_modules')], mainFields: ['module', 'main'] });
const M = await import(pathToFileURL(out).href);
rmSync(dir, { recursive: true, force: true });

// ---------------------------------------------------------------- Werkzeug

let failed = 0;
let passed = 0;
function check(cond, msg) {
  if (cond) { passed++; return; }
  failed++;
  console.error(`FAIL ${msg}`);
}

const tools = new Map();
const resources = new Map();
const fakeServer = {
  registerTool(name, config, cb) { tools.set(name, { config, cb }); },
  registerResource(name, uri, config, cb) { resources.set(uri, { config, cb }); },
};
const ctx = { waitUntil() {} };
M.registerReadTools(fakeServer, env, ctx);
M.registerReadResources(fakeServer, env, ctx);

/** Ruft ein Tool so auf wie das SDK: Eingabe prüfen, Handler, Ausgabe gegen das Schema prüfen. */
async function call(name, args = {}) {
  const t = tools.get(name);
  if (!t) throw new Error(`tool ${name} missing`);
  const parsed = t.config.inputSchema.safeParse(args);
  if (!parsed.success) return { inputError: parsed.error };
  const res = await t.cb(parsed.data, {});
  if (!res.isError) {
    const o = t.config.outputSchema.safeParse(res.structuredContent);
    check(o.success, `${name}: output schema ${o.success ? '' : JSON.stringify(o.error.issues.slice(0, 3))}`);
  }
  return res;
}

const FORBIDDEN = /^(owner_id|ownerid|author_id|authorid|user_id|userid|memberids|member_ids|reply_author_id|view_count|viewcount|ai_usage|aiusage|mcp_verified|launch_paid|launch|visibility_choice|badge.*|badges|rel)$/i;
function forbiddenKeys(v, path = '$', hits = []) {
  if (Array.isArray(v)) v.forEach((x, i) => forbiddenKeys(x, `${path}[${i}]`, hits));
  else if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) { if (FORBIDDEN.test(k)) hits.push(`${path}.${k}`); forbiddenKeys(x, `${path}.${k}`, hits); }
  return hits;
}

const outputs = [];
function keep(name, res) {
  outputs.push({ name, res });
  return res;
}

// ---------------------------------------------------------------- Direkt gelesen (Vergleichswerte)

async function direct(table, query) {
  return M.readAll(env, table, query);
}
const [liveRows, scoreRows] = await Promise.all([
  direct('public_listings', 'select=id,slug&order=id.asc'),
  direct('listing_scores', 'select=listing_id,model_version,total,computed_at,blocks&order=listing_id.asc,model_version.asc'),
]);
const checkCount = await (async () => {
  const r = await fetch(`${env.SUPABASE_URL}/rest/v1/listing_checks?select=listing_id&limit=1`, { headers: { apikey: env.SUPABASE_ANON_KEY, Authorization: `Bearer ${env.SUPABASE_ANON_KEY}`, Prefer: 'count=exact' } });
  return Number(/\/(\d+)$/.exec(r.headers.get('content-range') ?? '')?.[1] ?? NaN);
})();

// ---------------------------------------------------------------- 1. Paging mit Attrappe (2500 Zeilen in Seiten zu 1000)

{
  const realFetch = globalThis.fetch;
  const rows = Array.from({ length: 2500 }, (_, i) => ({ id: i }));
  let calls = 0;
  globalThis.fetch = async (_url, init) => {
    calls++;
    const [from, to] = String(init.headers.Range).split('-').map(Number);
    const page = rows.slice(from, Math.min(to, from + 999) + 1);
    return new Response(JSON.stringify(page), { status: 206, headers: { 'content-range': `${from}-${from + page.length - 1}/${rows.length}` } });
  };
  try {
    const got = await M.readAll({ SUPABASE_URL: 'https://example.invalid', SUPABASE_ANON_KEY: 'x' }, 'mock', 'select=id&order=id.asc');
    check(got.length === 2500 && calls === 3, `paging mock: ${got.length} rows in ${calls} calls`);
    // Eine Zeile fehlt am Ende: muss abbrechen statt still weniger zu liefern.
    globalThis.fetch = async (_url, init) => {
      const [from] = String(init.headers.Range).split('-').map(Number);
      const page = from === 0 ? rows.slice(0, 1000) : [];
      return new Response(JSON.stringify(page), { status: 206, headers: { 'content-range': `${from}-${from + 999}/2500` } });
    };
    let threw = false;
    try { await M.readAll({ SUPABASE_URL: 'https://example.invalid', SUPABASE_ANON_KEY: 'x' }, 'mock', 'select=id&order=id.asc'); } catch { threw = true; }
    check(threw, 'paging mock: short read must throw');
  } finally {
    globalThis.fetch = realFetch;
  }
}

// ---------------------------------------------------------------- 1b. Datenbank nicht erreichbar: busy:, nie Text der Datenbank

{
  const realFetch = globalThis.fetch;
  M.resetCatalogMemo();
  globalThis.fetch = async () => new Response('{"message":"relation secret_table does not exist","code":"42P01"}', { status: 500 });
  try {
    const r = await call('get_listing', { slug: 'doc-cheap' });
    check(r.isError && /^busy: /.test(r.content[0].text) && !/secret_table|42P01|HTTP/.test(r.content[0].text), `db down gives busy: without db text (${r.content?.[0]?.text})`);
    const s = await call('start_submission', { url: 'https://brand-new-tool-for-test.example' });
    check(!s.isError && s.structuredContent.listed === false, 'start_submission works without the catalog');
  } finally {
    globalThis.fetch = realFetch;
    M.resetCatalogMemo();
  }
}

// ---------------------------------------------------------------- 2. Stand, single flight, Vollständigkeit

M.resetCatalogMemo();
let fetches = 0;
{
  const realFetch = globalThis.fetch;
  globalThis.fetch = (...a) => { fetches++; return realFetch(...a); };
  try {
    const [a, b] = await Promise.all([M.getCatalog(env, ctx), M.getCatalog(env, ctx)]);
    check(a === b, 'single flight: both callers get the same catalog');
    const afterFirst = fetches;
    await M.getCatalog(env, ctx);
    check(fetches === afterFirst, 'memo: second call within 300 s does not fetch');
  } finally {
    globalThis.fetch = realFetch;
  }
}
const cat = await M.getCatalog(env, ctx);
const raw = await M.fetchRaw(env);
check(cat.listings.length > 100, `more than 100 live listings (${cat.listings.length})`);
check(cat.listings.length === liveRows.length, `catalog has every live listing (${cat.listings.length} of ${liveRows.length})`);
check(Number.isFinite(checkCount) && checkCount > 1000, `listing_checks over 1000 rows (${checkCount})`);
check(raw.checks.length === checkCount, `listing_checks read completely past 1000 (${raw.checks.length} of ${checkCount})`);

// ---------------------------------------------------------------- 3. Score gleich listing_scores für 10 zufällige Slugs

const slugOf = new Map(liveRows.map((r) => [r.id, r.slug]));
const storedBySlug = new Map();
for (const s of scoreRows) {
  if (s.model_version !== 'V1' || !slugOf.has(s.listing_id)) continue;
  if (!s.blocks || !Object.keys(s.blocks).length || String(s.computed_at).startsWith('1970-')) continue;
  storedBySlug.set(slugOf.get(s.listing_id), Number(s.total));
}
const candidates = cat.listings.filter((l) => l.check !== 'none' && storedBySlug.has(l.slug)).map((l) => l.slug);
const sample = [...candidates].sort(() => Math.random() - 0.5).slice(0, 10);
check(sample.length === 10, `10 random scored slugs (${sample.length})`);
for (const slug of sample) {
  const res = keep('get_listing', await call('get_listing', { slug }));
  check(!res.isError && res.structuredContent.score?.total === storedBySlug.get(slug), `get_listing ${slug}: score ${res.structuredContent?.score?.total} vs listing_scores ${storedBySlug.get(slug)}`);
  const sc = keep('get_score', await call('get_score', { slug }));
  check(!sc.isError && sc.structuredContent.score?.total === storedBySlug.get(slug), `get_score ${slug}: score equals listing_scores`);
  check(sc.structuredContent.lines.length >= 20, `get_score ${slug}: all rows (${sc.structuredContent.lines.length})`);
}

// ---------------------------------------------------------------- 4. Reihenfolge der ersten 10

const top = keep('search_listings', await call('search_listings', { limit: 10 }));
check(!top.isError && top.structuredContent.results.length === 10, 'search_listings returns 10');
{
  const seed = top.structuredContent.order.seed;
  const scoreOf = (slug) => {
    const l = cat.bySlug.get(slug);
    return l.check === 'none' ? null : storedBySlug.get(slug) ?? l.score.total;
  };
  const expected = cat.listings.map((l) => l.slug).sort(M.byShownScore(scoreOf, (s) => s, seed)).slice(0, 10);
  const got = top.structuredContent.results.map((r) => r.slug);
  check(JSON.stringify(got) === JSON.stringify(expected), `top 10 order equals score order\n  got      ${got.join(',')}\n  expected ${expected.join(',')}`);
  const tenths = top.structuredContent.results.map((r) => (r.score.total === null ? -1 : Math.round(r.score.total * 10)));
  check(tenths.every((t, i) => i === 0 || tenths[i - 1] >= t), 'top 10 scores never rise');
  for (const r of top.structuredContent.results) {
    check(r.score.total === storedBySlug.get(r.slug), `search ${r.slug}: score equals listing_scores`);
    check(r.tulimoa_url === `https://tulimoa.com/directory/${r.slug}`, `search ${r.slug}: tulimoa_url`);
  }
  // Seite 2 schließt an Seite 1 an.
  const p2 = await call('search_listings', { limit: 10, cursor: top.structuredContent.next_cursor });
  const expected2 = cat.listings.map((l) => l.slug).sort(M.byShownScore(scoreOf, (s) => s, seed)).slice(10, 20);
  check(JSON.stringify(p2.structuredContent.results.map((r) => r.slug)) === JSON.stringify(expected2), 'search page 2 continues the order');
}

// ---------------------------------------------------------------- 5. Alle Tools einmal, dazu Fehlerfälle

const someSlug = sample[0] ?? cat.listings[0].slug;
const withReview = [...cat.reviewsBySlug.entries()].find(([, rs]) => rs.length)?.[0] ?? someSlug;
const listed = cat.listings.find((l) => /^https?:\/\//.test(l.url));
keep('search_listings', await call('search_listings', { query: 'seo', agent_access: 'any', sort: 'new', limit: 5 }));
keep('search_listings', await call('search_listings', { category: 'developer-tools', min_score: 2, data_in_eu: true }));
keep('search_listings', await call('search_listings', { promise: 'tested', free_to_start: true, hq_in_eu: true }));
keep('top_listings', await call('top_listings', {}));
keep('top_listings', await call('top_listings', { category: 'marketing', limit: 5 }));
keep('get_reviews', await call('get_reviews', { slug: withReview }));
keep('compare_listings', await call('compare_listings', { slugs: sample.slice(0, 3) }));
const cats = keep('list_categories', await call('list_categories', {}));
check(cats.structuredContent.total_listings === cat.listings.length, 'list_categories total');
check(cats.structuredContent.categories.every((c) => (c.count === 0) === (c.url === null)), 'list_categories: url null only when empty');
keep('get_method', await call('get_method', {}));
const sub = keep('start_submission', await call('start_submission', { url: 'https://brand-new-tool-for-test.example' }));
check(!sub.isError && sub.structuredContent.listed === false && sub.structuredContent.submit_url === 'https://tulimoa.com/submit?url=https%3A%2F%2Fbrand-new-tool-for-test.example', 'start_submission: new site');
check(/submit_listing/.test(sub.structuredContent.sign_in), 'start_submission mentions submit_listing');
if (listed) {
  const s2 = keep('start_submission', await call('start_submission', { url: listed.url }));
  check(s2.structuredContent.listed === true && s2.structuredContent.listing.slug === listed.slug, `start_submission: ${listed.slug} is listed`);
}

const nf = await call('get_listing', { slug: 'no-such-listing-xyz-123' });
check(nf.isError && /^not_found: /.test(nf.content[0].text), 'unknown slug gives not_found:');
const badSlug = await call('get_listing', { slug: 'Bad Slug!' });
check(!!badSlug.inputError, 'bad slug rejected by the input schema');
const extra = await call('get_listing', { slug: someSlug, owner_id: 'x' });
check(!!extra.inputError, 'unknown input keys rejected (strict)');
const dup = await call('compare_listings', { slugs: [someSlug, someSlug] });
check(dup.isError && /^invalid_input: /.test(dup.content[0].text), 'duplicate compare slugs give invalid_input:');
const badCursor = await call('search_listings', { cursor: 'abc' });
check(!!badCursor.inputError, 'bad cursor rejected');
const badUrl = await call('start_submission', { url: 'https://localhost' });
check(badUrl.isError && /^invalid_input: /.test(badUrl.content[0].text), 'host without dot gives invalid_input:');
const tooLong = await call('search_listings', { query: 'x'.repeat(101) });
check(!!tooLong.inputError, 'query over 100 characters rejected');

// ---------------------------------------------------------------- 6. Allowlist der Ausgabe

const ownerIds = new Set(raw.listings.map((l) => l.owner_id).filter(Boolean));
const authorIds = new Set(raw.reviews.map((r) => r.author_id).filter(Boolean));
const memberIds = new Set(raw.members.map((m) => m.user_id).filter(Boolean));
const secretIds = [...ownerIds, ...authorIds, ...memberIds];
for (const { name, res } of outputs) {
  const hits = forbiddenKeys(res.structuredContent);
  check(hits.length === 0, `${name}: forbidden keys ${hits.slice(0, 5).join(', ')}`);
  // logo_url ist die Adresse im öffentlichen Speicher, die auch die Seite zeigt (logos/<Konto>/<Datei>). Sie bleibt,
  // alles andere darf keine Kontonummer enthalten.
  const json = JSON.stringify(res, (k, v) => (k === 'logo_url' ? undefined : v));
  const leaked = secretIds.filter((id) => json.includes(id));
  check(leaked.length === 0, `${name}: account ids leaked (${leaked.length})`);
  check(!/view_count|ai_usage|mcp_verified|launch_paid|badge_/.test(json), `${name}: forbidden field name in output`);
  for (const c of res.content ?? []) {
    if (c.type === 'text') check(!/[—–]/.test(c.text), `${name}: dash in text content`);
  }
  check(res.content?.[0]?.type === 'text' && res.content[0].text.length > 0, `${name}: has a short text`);
}
for (const [name, t] of tools) {
  check(t.config.annotations?.readOnlyHint === true && t.config.annotations?.destructiveHint === false && t.config.annotations?.idempotentHint === true && t.config.annotations?.openWorldHint === false, `${name}: annotations`);
  check(t.config._meta?.securitySchemes?.[0]?.type === 'noauth', `${name}: _meta securitySchemes noauth`);
  check(typeof t.config.title === 'string' && t.config.title && !/[—–]/.test(t.config.title + t.config.description), `${name}: title and description without dashes`);
}
check(JSON.stringify([...tools.keys()].sort()) === JSON.stringify([...M.READ_TOOL_NAMES].sort()), `nine read tools registered (${[...tools.keys()].join(', ')})`);
const methodRes = await resources.get('tulimoa://method').cb(new URL('tulimoa://method'), {});
check(/First wow/.test(methodRes.contents[0].text), 'resource tulimoa://method');

// getListingBySlug für den Kern
const s1 = await M.getListingBySlug(env, ctx, someSlug);
check(s1?.slug === someSlug && s1.tulimoa_url.endsWith(someSlug) && forbiddenKeys(s1).length === 0, 'getListingBySlug returns the summary');
check((await M.getListingBySlug(env, ctx, 'no-such-listing-xyz-123')) === null, 'getListingBySlug null for unknown');
check(Array.isArray(M.LISTED) && Array.isArray(M.NOT_LISTED), 'LISTED and NOT_LISTED exported');

// ---------------------------------------------------------------- 7. Über das echte SDK: JSON-Schemas, Prüfung der Ausgabe

{
  const { McpServer, InMemoryTransport } = await import('@modelcontextprotocol/server');
  const { Client } = await import('@modelcontextprotocol/client');
  const server = new McpServer({ name: 'tulimoa', version: 'test' });
  M.registerReadTools(server, env, ctx);
  M.registerReadResources(server, env, ctx);
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  await server.connect(serverSide);
  const client = new Client({ name: 'test-read', version: '0' });
  await client.connect(clientSide);
  const { tools: listed2 } = await client.listTools();
  check(listed2.length === 9, `SDK tools/list has 9 tools (${listed2.length})`);
  for (const t of listed2) {
    check(t.inputSchema?.additionalProperties === false && !!t.outputSchema, `SDK ${t.name}: strict input schema and output schema`);
    check(t.annotations?.readOnlyHint === true && t._meta?.securitySchemes?.[0]?.type === 'noauth', `SDK ${t.name}: annotations and _meta`);
  }
  const calls = {
    search_listings: { limit: 3 }, top_listings: {}, get_listing: { slug: someSlug }, get_score: { slug: someSlug }, get_reviews: { slug: someSlug },
    compare_listings: { slugs: sample.slice(0, 2) }, list_categories: {}, get_method: {}, start_submission: { url: 'https://brand-new-tool-for-test.example' },
  };
  for (const [name, args] of Object.entries(calls)) {
    const r = await client.callTool({ name, arguments: args });
    check(!r.isError && r.structuredContent && r.content.some((c) => c.type === 'text'), `SDK ${name}: call passes output validation`);
  }
  const nf2 = await client.callTool({ name: 'get_listing', arguments: { slug: 'no-such-listing-xyz-123' } });
  check(nf2.isError && /^not_found: /.test(nf2.content[0].text), 'SDK unknown slug gives not_found:');
  const { resources: res2 } = await client.listResources();
  check(res2.some((r) => r.uri === 'tulimoa://method') && res2.some((r) => r.uri === 'tulimoa://categories'), 'SDK resources listed');
  await client.close();
}

console.log(`${passed} passed, ${failed} failed. ${cat.listings.length} live listings, ${raw.checks.length} check rows, ${raw.reviews.length} accepted reviews, ${fetches} GETs for one catalog.`);
process.exit(failed ? 1 : 0);
