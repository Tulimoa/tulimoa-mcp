// T2 get_listing, T3 get_score, T4 get_reviews: ein Listing, so wie seine Seite /directory/<slug> es zeigt, und nicht mehr.
import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/server";
import type { Env } from "../../types";
import { detailOf, linesOf, promiseDetail, reviewOut, runsOf, scoreDetail, scoreSummary, tulimoaUrl, ROWS_URL } from "../../data/views";
import {
  READ_ANNOTATIONS, READ_META, fail, notFound, ok, promiseDetailSchema, promiseStateSchema, scoreDetailSchema, slugSchema, withCatalog,
} from "./common";

const nullableStr = z.string().nullable();
const fitSchema = z.strictObject({ subject: z.string(), text: z.string() }).nullable();

const listingOutput = z.strictObject({
  slug: z.string(),
  name: z.string(),
  tagline: z.string(),
  about: z.string().describe("The description on the listing page."),
  ideal_for: fitSchema,
  not_for: fitSchema,
  features: z.array(z.string()),
  use_cases: z.array(z.string()),
  integrations: nullableStr,
  category: z.strictObject({ id: z.string(), label: z.string(), url: z.string() }),
  country: z.strictObject({ code: z.string(), label: z.string() }).nullable(),
  pricing: z.strictObject({ model: nullableStr, label: z.string(), line: z.string(), detail: nullableStr }),
  details: z.array(z.strictObject({ label: z.string(), value: z.string() })).describe("The facts box of the listing page."),
  agent: z.strictObject({ label: nullableStr, mcp_url: nullableStr, docs_url: nullableStr, tool_count: z.number().int().nullable() }),
  links: z.strictObject({ website: nullableStr, docs: nullableStr, changelog: nullableStr }),
  logo_url: nullableStr,
  score: scoreDetailSchema,
  check_state: z.enum(["checked", "blocked", "none"]).describe("checked: rows stored. blocked: the website did not let the checker read it. none: not checked yet."),
  checked_at: nullableStr,
  promise: promiseDetailSchema,
  activity: z.strictObject({ last_active: nullableStr, days: z.number().int().nullable() }).describe("Last action of the founder on Tulimoa."),
  latest_release: nullableStr,
  accepted_reviews: z.number().int(),
  published_at: z.string(),
  changed_at: z.string(),
  tulimoa_url: z.string(),
  method_url: z.string(),
});

const lineSchema = z.strictObject({
  key: z.string(),
  block: z.string(),
  label: z.string(),
  max: z.number(),
  got: z.number(),
  state: z.enum(["yes", "no", "pending"]),
  value: z.number().nullable(),
  tier: nullableStr,
  found: nullableStr.describe("What Tulimoa found, at most 200 characters."),
  source: nullableStr,
  checked_at: nullableStr,
  help: z.string(),
});

const scoreOutput = z.strictObject({
  slug: z.string(),
  name: z.string(),
  score: scoreDetailSchema,
  shown: z.string(),
  check_state: z.enum(["checked", "blocked", "none"]),
  lines: z.array(lineSchema).describe("Every row of the score. Pending rows are not checked yet; they are not failed."),
  promise_test: z.strictObject({
    state: promiseStateSchema,
    text: nullableStr,
    minutes: z.number().nullable(),
    measured_seconds: z.number().nullable(),
    path: z.array(z.string()),
    tested_at: nullableStr,
    run_by: nullableStr,
    runs: z.array(z.strictObject({ kind: z.string(), finished_at: z.string(), kept: z.boolean(), duration_seconds: z.number().nullable() })),
  }),
  open_points: z.number().nullable().describe("Points not checked yet, null while the tool is not checked."),
  what_is_missing: z.array(z.strictObject({ key: z.string(), label: z.string(), points: z.number(), help: z.string() })).describe("Rows checked and not met."),
  tulimoa_url: z.string(),
  method_url: z.string(),
});

const reviewSchema = z.strictObject({
  id: z.string(),
  created_at: z.string(),
  task: nullableStr.describe("What the reviewer tried to do."),
  minutes: z.enum(["under3", "3to5", "5to10", "over10", "never"]).nullable().describe("Time to the first result."),
  stuck: nullableStr.describe("What got in the way."),
  keep: z.enum(["yes", "no", "unsure"]).nullable().describe("Would keep using the tool."),
  body: z.string(),
  tried_via_tulimoa: z.boolean(),
  helpful: z.number().int(),
  counts_for_score: z.boolean().describe("false for reviews by the founder or the team."),
  author: z.strictObject({ name: z.string(), profile_url: z.string() }).nullable(),
  reply: z.strictObject({ body: z.string(), created_at: z.string() }).nullable().describe("The founder's reply."),
});

const reviewsInput = z.strictObject({
  slug: slugSchema,
  limit: z.number().int().min(1).max(20).optional().describe("Reviews per page, 1 to 20, default 10."),
  cursor: z.string().max(10).regex(/^o\d{1,5}$/, "Pass next_cursor from the previous call unchanged.").optional().describe("next_cursor from the previous call."),
});

const reviewsOutput = z.strictObject({
  slug: z.string(),
  accepted_total: z.number().int().describe("All accepted reviews."),
  counted_for_score: z.number().int().describe("Accepted reviews that count for the score."),
  count: z.number().int(),
  next_cursor: nullableStr,
  reviews: z.array(reviewSchema),
  url: z.string(),
});

const fmtScore = (shown: string, pending: number | null | undefined) =>
  shown === "No score yet" ? "no score yet" : `score ${shown} of 10${pending ? `, ${pending.toFixed(1)} points pending` : ""}`;

export function registerListingTools(server: McpServer, env: Env, ctx: ExecutionContext): void {
  server.registerTool(
    "get_listing",
    {
      title: "Get one listing",
      description:
        "Everything the Tulimoa listing page shows for one AI tool or MCP server: description, ideal for and not for, " +
        "key features, pricing, facts, agent access (MCP server address, docs, tool count), the score with its six blocks, " +
        "the founder's promise and its test, activity and the number of accepted reviews. Use after search_listings. " +
        "For every row of the score call get_score, for the reviews call get_reviews.",
      inputSchema: z.strictObject({ slug: slugSchema }),
      outputSchema: listingOutput,
      annotations: READ_ANNOTATIONS,
      _meta: READ_META,
    },
    async ({ slug }) =>
      withCatalog(env, ctx, "get_listing", (c) => {
        const l = c.bySlug.get(slug);
        if (!l) return notFound(slug);
        const d = detailOf(l);
        const s = scoreSummary(l);
        const text = [
          `${d.name}: ${d.tagline}`,
          `${d.category.label}, ${d.pricing.line}, ${fmtScore(s.shown, s.pending)}.`,
          d.promise.state === "missing" ? "No promise stated." : `Promise: in ${d.promise.minutes} min you have ${d.promise.text} (${d.promise.state === "kept" ? "kept in the test" : d.promise.state === "retry" ? "not kept in the last test" : "not tested yet"}).`,
          d.tulimoa_url,
        ].join("\n");
        return ok(d, text, [{ uri: d.tulimoa_url, name: d.slug, title: d.name, description: d.tagline }]);
      }),
  );

  server.registerTool(
    "get_score",
    {
      title: "Score rows and promise test",
      description:
        "Every row of the Tulimoa score of one listing: what was checked, what was found, the points and what is still " +
        "missing, plus the test of the founder's promise with its runs. Pending rows are not checked yet; they are not " +
        "failed. Use it to explain a score or to compare details.",
      inputSchema: z.strictObject({ slug: slugSchema }),
      outputSchema: scoreOutput,
      annotations: READ_ANNOTATIONS,
      _meta: READ_META,
    },
    async ({ slug }) =>
      withCatalog(env, ctx, "get_score", (c) => {
        const l = c.bySlug.get(slug);
        if (!l) return notFound(slug);
        const score = scoreDetail(l);
        const s = scoreSummary(l);
        const lines = linesOf(l);
        const p = promiseDetail(l);
        const missing = lines.filter((x) => x.state === "no").map((x) => ({ key: x.key, label: x.label, points: x.max, help: x.help }));
        const structured = {
          slug: l.slug,
          name: l.name,
          score,
          shown: s.shown,
          check_state: l.check,
          lines,
          promise_test: { ...p, runs: runsOf(c.runsBySlug.get(l.slug) ?? []) },
          open_points: score ? score.pending : null,
          what_is_missing: missing,
          tulimoa_url: tulimoaUrl(l.slug),
          method_url: ROWS_URL,
        };
        const blocks = score ? Object.values(score.blocks).map((b) => `${b.label} ${b.got.toFixed(1)} of ${b.max.toFixed(1)}`).join(", ") : "not checked yet";
        const text = [
          `${l.name}: ${fmtScore(s.shown, s.pending)}.`,
          `Blocks: ${blocks}.`,
          missing.length ? `Missing: ${missing.slice(0, 6).map((m) => m.label).join("; ")}${missing.length > 6 ? `; and ${missing.length - 6} more` : ""}.` : "Nothing checked and missing.",
          tulimoaUrl(l.slug),
        ].join("\n");
        return ok(structured, text, [{ uri: tulimoaUrl(l.slug), name: l.slug, title: l.name, description: `Score ${s.shown}` }]);
      }),
  );

  server.registerTool(
    "get_reviews",
    {
      title: "Accepted reviews",
      description:
        "Accepted user reviews of one listing, newest first: what the reviewer tried, how long the first result took, " +
        "what got in the way, whether they would keep using it, and the founder's reply. Reviews by the founder or the " +
        "team never count for the score (counts_for_score false). Paged with next_cursor.",
      inputSchema: reviewsInput,
      outputSchema: reviewsOutput,
      annotations: READ_ANNOTATIONS,
      _meta: READ_META,
    },
    async (args) =>
      withCatalog(env, ctx, "get_reviews", (c) => {
        const a = args as z.infer<typeof reviewsInput>;
        const l = c.bySlug.get(a.slug);
        if (!l) return notFound(a.slug);
        const all = c.reviewsBySlug.get(l.slug) ?? [];
        const offset = a.cursor ? Number(a.cursor.slice(1)) : 0;
        if (!Number.isFinite(offset)) return fail("invalid_input", "The cursor is not valid. Pass next_cursor from the previous call unchanged.");
        const limit = a.limit ?? 10;
        const page = all.slice(offset, offset + limit).map(reviewOut);
        const end = offset + page.length;
        const url = `${tulimoaUrl(l.slug)}#panel-reviews`;
        const structured = {
          slug: l.slug,
          accepted_total: all.length,
          counted_for_score: all.filter((r) => r.countsForScore).length,
          count: page.length,
          next_cursor: end < all.length ? `o${end}` : null,
          reviews: page,
          url,
        };
        const text = all.length
          ? [`${l.name}: ${all.length} accepted review${all.length === 1 ? "" : "s"}, ${structured.counted_for_score} counting for the score.`, ...page.slice(0, 5).map((r) => `${r.created_at.slice(0, 10)}: ${r.body.length > 160 ? `${r.body.slice(0, 159).trimEnd()}…` : r.body}`), url].join("\n")
          : `${l.name} has no accepted review yet. ${url}`;
        return ok(structured, text, [{ uri: url, name: `${l.slug}-reviews`, title: `Reviews of ${l.name}` }]);
      }),
  );
}
