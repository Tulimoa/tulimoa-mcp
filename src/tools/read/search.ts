// T1 search_listings und T5 top_listings. Gesucht und geordnet wird im Speicher über den Lese-Stand, mit den Regeln der
// Seite: Ordnung nach angezeigtem Score (byShownScore, Samen = Tag in UTC), ohne Prüfung zuletzt. Filter wie die Seite:
// Agent-Zugang aus agent.label, Daten in der EU wie die Zeile „Data“, Sitz in der EU aus der Länderliste.
import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/server";
import type { Env } from "../../types";
import { byShownScore, shownTenths, utcDay } from "../../data/vendor/order";
import { PRICING, type PricingModel } from "../../data/vendor/catalog";
import { shownScore, type PublicListing } from "../../data/vendor/listing";
import { categoryOut, summaryOf, ORDER_URL } from "../../data/views";
import {
  CATEGORY_IDS, READ_ANNOTATIONS, READ_META, fail, listingSummarySchema, ok, shortLine, withCatalog,
} from "./common";

const DAY_RE = /^\d{8}$/;
const CURSOR_RE = /^o(\d{1,5})(?:-d(\d{8}))?$/;

const searchInput = z.strictObject({
  query: z
    .string()
    .trim()
    .min(1)
    .max(100)
    .optional()
    .describe("Words to look for, case-insensitive. Every word must appear in the name, short line, description, key features, integrations or category. Plain text, no wildcards."),
  category: z.enum(CATEGORY_IDS).optional().describe("One category id. Call list_categories for ids and counts."),
  pricing: z.enum(["free", "freemium", "paid", "lifetime"]).optional().describe("Pricing model as the founder states it."),
  free_to_start: z.boolean().optional().describe("true: only tools that are free or have a free plan. false or left out: no filter."),
  agent_access: z.enum(["mcp", "api", "any"]).optional().describe("mcp: an MCP server. api: an API. any: either. Same rule as the label on the site."),
  promise: z.enum(["kept", "tested", "any"]).optional().describe("kept: the test kept the founder's promise. tested: tested at least once, kept or not. any: a promise is stated."),
  min_score: z.number().min(0).max(10).optional().describe("Lowest score as shown with one decimal. Tools without a score drop out."),
  data_in_eu: z.boolean().optional().describe("true: data stays in the EU or EU hosting is available. false or left out: no filter."),
  hq_in_eu: z.boolean().optional().describe("true: the company is based in an EU country. false or left out: no filter."),
  sort: z.enum(["score", "new"]).optional().describe("score (default): highest score first, equal scores in a random order drawn each day. new: newest listings first."),
  limit: z.number().int().min(1).max(50).optional().describe("Results per page, 1 to 50, default 10."),
  cursor: z.string().max(40).regex(CURSOR_RE, "Pass next_cursor from the previous call unchanged.").optional().describe("next_cursor from the previous call, with the same filters."),
});

const orderSchema = z.strictObject({
  sort: z.enum(["score", "new"]),
  seed: z.string().nullable().describe("UTC day that decides the random order of equal scores."),
  rule: z.string(),
  url: z.string(),
});

const searchOutput = z.strictObject({
  count: z.number().int().describe("Results in this page."),
  total: z.number().int().describe("All matches."),
  next_cursor: z.string().nullable().describe("Pass as cursor for the next page, null on the last page."),
  order: orderSchema,
  results: z.array(listingSummarySchema),
});

const topInput = z.strictObject({
  category: z.enum(CATEGORY_IDS).optional().describe("One category id, or leave out for the whole directory."),
  limit: z.number().int().min(1).max(10).optional().describe("How many, 1 to 10, default 3."),
});

const topOutput = z.strictObject({
  category: z.strictObject({ id: z.string(), label: z.string(), intro: z.string(), url: z.string().nullable() }).nullable(),
  label: z.string(),
  items: z.array(listingSummarySchema),
});

type SearchArgs = z.infer<typeof searchInput>;

const SCORE_RULE = "Highest score first, as shown with one decimal. Equal scores in a random order that is drawn anew every UTC day. Tools without a score come last. Money never changes the order.";
const NEW_RULE = "Newest listings first, by the day they went live.";

/** Der Tag als Samen, aus dem Cursor (YYYYMMDD) oder heute. */
const seedOf = (d?: string) => (d && DAY_RE.test(d) ? `${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6, 8)}` : utcDay());

export function matches(l: PublicListing, a: SearchArgs, haystack: string): boolean {
  if (a.category && l.category.id !== a.category) return false;
  if (a.pricing && l.pricing.model !== a.pricing) return false;
  if (a.free_to_start === true && !(l.pricing.model && PRICING[l.pricing.model as PricingModel]?.free)) return false;
  if (a.agent_access === "mcp" && !l.agent.label?.includes("MCP")) return false;
  if (a.agent_access === "api" && !l.agent.label?.includes("API")) return false;
  if (a.agent_access === "any" && !l.agent.label) return false;
  if (a.promise === "kept" && l.promise?.state !== "kept") return false;
  if (a.promise === "tested" && l.promise?.state !== "kept" && l.promise?.state !== "retry") return false;
  if (a.promise === "any" && !l.promise) return false;
  if (typeof a.min_score === "number") {
    const s = shownScore(l);
    if (s === null || shownTenths(s) < Math.round(a.min_score * 10)) return false;
  }
  if (a.data_in_eu === true && !l.extra.dataInEu) return false;
  if (a.hq_in_eu === true && !l.extra.hqInEu) return false;
  if (a.query) {
    const words = a.query.toLowerCase().split(/\s+/).filter(Boolean).slice(0, 10);
    if (!words.every((w) => haystack.includes(w))) return false;
  }
  return true;
}

const byNew = (a: PublicListing, b: PublicListing) =>
  String(b.publishedAt ?? "").localeCompare(String(a.publishedAt ?? "")) || (a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0);

export function registerSearchTools(server: McpServer, env: Env, ctx: ExecutionContext): void {
  server.registerTool(
    "search_listings",
    {
      title: "Search AI tools and MCP servers",
      description:
        "Find AI tools and MCP servers in the Tulimoa directory. Every live listing has a Tulimoa score from 0 to 10 " +
        "that checks the first minutes of a new user. Filter by words, category, pricing, agent access (MCP or API), " +
        "the tested promise, minimum score and EU data or EU company. Results are ordered by score like the directory on " +
        "tulimoa.com (or newest first) and paged with next_cursor. Use this for any 'find or recommend a tool for X' " +
        "request, then call get_listing or get_score for one result. Give the user each tulimoa_url.",
      inputSchema: searchInput,
      outputSchema: searchOutput,
      annotations: READ_ANNOTATIONS,
      _meta: READ_META,
    },
    async (args) =>
      withCatalog(env, ctx, "search_listings", (c) => {
        const a = args as SearchArgs;
        const sort = a.sort ?? "score";
        const limit = a.limit ?? 10;
        let offset = 0;
        let seedDay: string | undefined;
        if (a.cursor) {
          const m = CURSOR_RE.exec(a.cursor);
          if (!m) return fail("invalid_input", "The cursor is not valid. Pass next_cursor from the previous call unchanged.");
          offset = Number(m[1]);
          seedDay = m[2];
        }
        const seed = sort === "score" ? seedOf(seedDay) : null;
        const hits = c.listings.filter((l) => matches(l, a, c.haystack.get(l.slug) ?? ""));
        hits.sort(seed ? byShownScore<PublicListing>(shownScore, (l) => l.slug, seed) : byNew);
        const page = hits.slice(offset, offset + limit);
        const end = offset + page.length;
        const next = end < hits.length ? `o${end}${seed ? `-d${seed.replace(/-/g, "")}` : ""}` : null;
        const results = page.map(summaryOf);
        const structured = {
          count: results.length,
          total: hits.length,
          next_cursor: next,
          order: { sort, seed, rule: sort === "score" ? SCORE_RULE : NEW_RULE, url: ORDER_URL },
          results,
        };
        const head = hits.length
          ? `${results.length} of ${hits.length} listings${sort === "score" ? ", highest score first" : ", newest first"}:`
          : offset > 0 ? "No more results." : "No matching listings. Try fewer words or fewer filters.";
        const text = [head, ...results.map((r, i) => shortLine(offset + i + 1, r)), ...(next ? [`More: call again with cursor ${next}.`] : [])].join("\n");
        return ok(structured, text, results.slice(0, 10).map((r) => ({ uri: r.tulimoa_url, name: r.slug, title: r.name, description: r.tagline })));
      }),
  );

  server.registerTool(
    "top_listings",
    {
      title: "Highest scores",
      description:
        "The highest Tulimoa scores among checked listings, for the whole directory or one category. Same rule as the " +
        "'Highest scores' box on tulimoa.com: checked tools with a score above 0, highest first, equal scores in a random " +
        "order drawn each day. Money never changes the order. Use it for 'what is the best tool for X' when X is a category.",
      inputSchema: topInput,
      outputSchema: topOutput,
      annotations: READ_ANNOTATIONS,
      _meta: READ_META,
    },
    async (args) =>
      withCatalog(env, ctx, "top_listings", (c) => {
        const a = args as z.infer<typeof topInput>;
        const n = a.limit ?? 3;
        const seed = utcDay();
        // topByScore (data.ts): geprüft, Score über 0, byScore.
        const items = c.listings
          .filter((l) => (!a.category || l.category.id === a.category) && l.check === "checked" && l.score.total > 0)
          .sort(byShownScore<PublicListing>(shownScore, (l) => l.slug, seed))
          .slice(0, n)
          .map(summaryOf);
        const category = a.category ? categoryOut(a.category, c) : null;
        const structured = { category, label: "Highest scores", items };
        const head = items.length
          ? `Highest scores${category ? ` in ${category.label}` : ""}:`
          : `No checked listing with a score${category ? ` in ${category.label}` : ""} yet.`;
        const text = [head, ...items.map((r, i) => shortLine(i + 1, r))].join("\n");
        return ok(structured, text, items.map((r) => ({ uri: r.tulimoa_url, name: r.slug, title: r.name, description: r.tagline })));
      }),
  );
}
