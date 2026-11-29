import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/server";
import { makeSupabase, type SupabaseClient } from "../supabase";
import type { Env } from "../types";
import { CATEGORY_IDS, EU_COUNTRY_CODES } from "../constants";
import { cacheGet, cacheKeyFor, cachePut } from "../cache";
import { byShownScore, utcDay } from "../order";

const inputSchema = z.object({
  query: z
    .string()
    .min(1)
    .max(100)
    .optional()
    .describe("Free-text terms matched against the listing name and short description."),
  category: z
    .enum(CATEGORY_IDS)
    .optional()
    .describe("Restrict to one category id. Call list_categories for valid ids."),
  pricing_model: z
    .enum(["free", "freemium", "paid", "lifetime"])
    .optional()
    .describe("Restrict to a pricing model."),
  mcp: z.boolean().optional().describe("true = only tools that expose their own MCP server."),
  eu_only: z
    .boolean()
    .optional()
    .describe("true = only tools whose company country is in the EU."),
  sort: z
    .enum(["score", "new", "popular", "viewed"])
    .optional()
    .describe(
      "Result order. Default: score, by the same rule as the Tulimoa directory: highest Tulimoa score first, " +
        "tools with the same score in a random order that is drawn anew every day, tools without a score last. " +
        "new: newest first. popular: tools that carried the former Tulimoa badge first, then most viewed. " +
        "viewed: most viewed first.",
    ),
  limit: z.number().int().min(1).max(50).optional().describe("Max results (1-50, default 20)."),
});

// Muss zur SELECT-Projektion passen; DB-seitig nullbare Felder defensiv nullish, damit die
// Server-Validierung nie einen erfolgreichen Call abweist.
const outputSchema = z.object({
  count: z.number().int().describe("Number of results returned."),
  results: z
    .array(
      z.looseObject({
        slug: z.string(),
        name: z.string(),
        short_description: z.string().nullish(),
        category: z.string().nullish(),
        mcp: z.boolean().nullish(),
        country: z.string().nullish(),
        pricing_model: z.string().nullish(),
        url: z.string().nullish(),
        score: z.number().nullish().describe("Tulimoa score from 0 to 10, null while the tool is not checked yet."),
      }),
    )
    .describe("Lean listing rows; call get_listing(slug) for full detail."),
});

type SearchArgs = {
  query?: string;
  category?: string;
  pricing_model?: "free" | "freemium" | "paid" | "lifetime";
  mcp?: boolean;
  eu_only?: boolean;
  sort?: "score" | "new" | "popular" | "viewed";
  limit?: number;
};

// Lean projection: nur was der Agent zum Entscheiden + Verlinken braucht. Dazu der gespeicherte Score
// (listing_scores, anon liest die Zeilen öffentlicher Listings), in der Ausgabe als score.
const SELECT = "slug,name,short_description,category,mcp,country,pricing_model,url,listing_scores(total,computed_at)";

// Die Sortierung „score“ holt alle Treffer bis zu dieser Zahl und ordnet sie im Worker (src/order.ts), weil der
// Zufall bei gleichem Score nicht in der Datenbank liegt. Reicht bis etwa 1000 live Listings (Grenze von PostgREST),
// darüber braucht es eine Sicht mit Score und eine Ordnung in der Datenbank.
const SCORE_POOL = 1000;

/** Der zuletzt gerechnete Score (bei einem neuen Modell steht dessen Zeile zuletzt), ohne Zeile null. */
function latestScore(rows: unknown): number | null {
  if (!Array.isArray(rows) || !rows.length) return null;
  const last = [...rows].sort((a, b) => String(b?.computed_at ?? "").localeCompare(String(a?.computed_at ?? "")))[0];
  const n = Number(last?.total);
  return last && last.total !== null && Number.isFinite(n) ? n : null;
}

function buildQuery(supabase: SupabaseClient, args: SearchArgs) {
  // Kanonisches Public-Visibility-Gate (wie /discover). RLS ist der Backstop.
  let q = supabase
    .from("listings")
    .select(SELECT)
    .eq("status", "approved")
    .not("published_at", "is", null);

  if (args.category) q = q.eq("category", args.category);
  if (args.pricing_model) q = q.eq("pricing_model", args.pricing_model);
  if (typeof args.mcp === "boolean") q = q.eq("mcp", args.mcp);
  if (args.eu_only) q = q.in("country", EU_COUNTRY_CODES);
  if (args.query) {
    // PostgREST or-Filter ist komma-/klammer-delimited → Metazeichen entfernen.
    const term = args.query.replace(/[%,()]/g, " ").trim();
    if (term) q = q.or(`name.ilike.%${term}%,short_description.ilike.%${term}%`);
  }

  const lim = Math.min(args.limit ?? 20, 50);

  // Standard ist „score“ wie im Verzeichnis (Florian 2026-11-29, Befund L031: vorher „popular“ mit Badge zuerst).
  // Die übrigen Sortierungen bleiben wählbar.
  switch (args.sort ?? "score") {
    case "score":
      return q.limit(SCORE_POOL);
    case "new":
      return q.order("created_at", { ascending: false }).limit(lim);
    case "viewed":
      return q
        .order("view_count", { ascending: false })
        .order("created_at", { ascending: false })
        .limit(lim);
    default: // popular, die alte Ordnung von /discover
      return q
        .order("badge_verified_since", { ascending: true, nullsFirst: false })
        .order("view_count", { ascending: false })
        .order("created_at", { ascending: false })
        .limit(lim);
  }
}

export function registerSearchListings(server: McpServer, env: Env, ctx: ExecutionContext) {
  server.registerTool(
    "search_listings",
    {
      title: "Search SaaS listings",
      description:
        "Find SaaS tools in the Tulimoa directory that an AI agent or team can plug into. " +
        "Discover tools by topic, category, pricing, MCP support, or EU hosting. Returns only " +
        "approved, published listings. By default the highest Tulimoa score comes first, by the same rule as " +
        "the directory on tulimoa.com. Use this for any 'find/recommend a tool for X' request, " +
        "then call get_listing for full detail on a specific result.",
      inputSchema,
      outputSchema,
    },
    async (args) => {
      const a = args as SearchArgs;
      const sort = a.sort ?? "score";
      const lim = Math.min(a.limit ?? 20, 50);
      // Der Zufall bei gleichem Score wechselt mit dem Tag in UTC. Der Tag gehört darum in den Schlüssel, sonst
      // gälte ein Treffer von 23:58 noch nach Mitternacht.
      const day = sort === "score" ? utcDay() : undefined;
      const key = cacheKeyFor("search", {
        query: a.query,
        category: a.category,
        pricing_model: a.pricing_model,
        mcp: a.mcp,
        eu_only: a.eu_only,
        sort,
        limit: lim,
        day,
      });

      let results = (await cacheGet(key)) as Array<Record<string, unknown>> | null;
      if (!results) {
        // Globaler (per-colo) DB-Cap: nur auf dem Cache-Miss-Pfad, schützt Supabase.
        const { success } = await env.RL_DB.limit({ key: "db" });
        if (!success) {
          return {
            content: [{ type: "text" as const, text: "Service is busy right now, please retry in a moment." }],
            isError: true,
          };
        }
        const { data, error } = await buildQuery(makeSupabase(env), a);
        if (error) {
          return {
            content: [{ type: "text" as const, text: `Search failed: ${error.message}` }],
            isError: true,
          };
        }
        let rows = (data ?? []).map(({ listing_scores, ...r }) => ({ ...r, score: latestScore(listing_scores) }));
        if (day) rows = rows.sort(byShownScore((r) => r.score, (r) => r.slug, day)).slice(0, lim);
        results = rows as Array<Record<string, unknown>>;
        cachePut(ctx, key, results, 300);
      }

      const lines = results
        .map(
          (r) =>
            `- ${r.name} (${r.category}, ${r.pricing_model ?? "n/a"}${r.mcp ? ", MCP" : ""}) — ${r.url}  [slug: ${r.slug}]`,
        )
        .join("\n");
      return {
        content: [
          {
            type: "text" as const,
            text: results.length ? `${results.length} listing(s):\n${lines}` : "No matching listings found.",
          },
        ],
        structuredContent: { count: results.length, results },
      };
    },
  );
}
