// my_listings (2.0.0): die Listings, die dem angemeldeten Konto gehoeren oder in deren Team es ist, mit Status und
// offener Aenderung. Der Worker ruft mit dem Dienstschluessel public.mcp_my_listings(p_user) (Vertrag C3):
// { ok:true, listings:[{ slug, name, status, live, change_pending, score_total, score_pending, promise_state,
//   submitted_via, created_at, dashboard_url, tulimoa_url }] }.
// Nur lesend, aber an das Konto gebunden: darum hinter der Anmeldung wie die Schreib-Tools.

import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/server";
import { adminClient, hasWrite } from "../../auth";
import type { Env, McpUser } from "../../types";
import { WRITE_META, callRpc, dashboardUrl, errorText, fail, needSignIn, tulimoaUrl, SLUG } from "./common";

const item = z.looseObject({
  slug: z.string(),
  name: z.string().nullable(),
  status: z.string().nullable().describe("pending (in review), approved or rejected."),
  live: z.boolean().nullable().describe("true when the listing is public on tulimoa.com."),
  change_pending: z.boolean().nullable().describe("true when a change waits for a person at Tulimoa to check it."),
  score_total: z.number().nullable().describe("Tulimoa score from 0 to 10, null before the first check."),
  score_pending: z.number().nullable().describe("Points not checked yet. They are not failed."),
  promise_state: z.string().nullable().describe("State of the first wow test: missing, pending, kept or retry."),
  submitted_via: z.string().nullable(),
  created_at: z.string().nullable(),
  dashboard_url: z.string(),
  tulimoa_url: z.string().nullable().describe("Public page; it works once the listing is live."),
});

const outputSchema = z.object({
  count: z.number(),
  listings: z.array(item),
});

const str = (v: unknown): string | null => (typeof v === "string" ? v : null);
const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);
const bool = (v: unknown): boolean | null => (typeof v === "boolean" ? v : null);

export function registerMyListings(server: McpServer, env: Env, user: McpUser | null) {
  server.registerTool(
    "my_listings",
    {
      title: "Your Tulimoa listings",
      description:
        "List the Tulimoa listings that belong to the signed-in user or their team: status (pending, approved, rejected), whether it is live, " +
        "whether a change waits for review, the score and the state of the first wow test, with the dashboard link. Use it to find the slug " +
        "for edit_listing and to follow a submission. Needs the user's Tulimoa sign-in.",
      inputSchema: z.object({}),
      outputSchema,
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
      _meta: WRITE_META,
    },
    async () => {
      const denied = needSignIn(user, hasWrite(user));
      if (denied || !user) return denied ?? fail("sign_in_needed: sign in to your Tulimoa account first.");
      if (!env.SUPABASE_SERVICE_ROLE) return fail("busy: reading your listings over MCP opens shortly. Until then, see https://dashboard.tulimoa.com.");

      const { answer, missing, failed } = await callRpc(adminClient(env), "mcp_my_listings", { p_user: user.userId });
      if (missing) return fail("busy: reading your listings over MCP opens shortly. Until then, see https://dashboard.tulimoa.com.");
      const r = answer ?? {};
      if (failed || r.ok !== true || !Array.isArray(r.listings)) return fail(errorText(r, { action: "list" }));

      const listings = (r.listings as unknown[])
        .filter((x): x is Record<string, unknown> => !!x && typeof x === "object" && typeof (x as { slug?: unknown }).slug === "string")
        .filter((x) => SLUG.test(x.slug as string))
        .map((x) => {
          const slug = x.slug as string;
          return {
            slug,
            name: str(x.name),
            status: str(x.status),
            live: bool(x.live),
            change_pending: bool(x.change_pending),
            score_total: num(x.score_total),
            score_pending: num(x.score_pending),
            promise_state: str(x.promise_state),
            submitted_via: str(x.submitted_via),
            created_at: str(x.created_at),
            dashboard_url: dashboardUrl(slug),
            tulimoa_url: str(x.tulimoa_url) ?? tulimoaUrl(slug),
          };
        });

      const lines = listings.map((l) => {
        const state = l.live ? "live" : (l.status ?? "unknown");
        const score = l.score_total === null ? "no score yet" : `score ${l.score_total.toFixed(1)} of 10`;
        const change = l.change_pending ? ", a change waits for review" : "";
        return `${l.name ?? l.slug} (${l.slug}): ${state}, ${score}${change}. ${l.dashboard_url}`;
      });
      const text = listings.length
        ? `${listings.length} listing${listings.length === 1 ? "" : "s"}:\n${lines.join("\n")}`
        : "This account has no listings yet. submit_listing adds one, start_submission gives the link to the web form.";
      return { content: [{ type: "text" as const, text }], structuredContent: { count: listings.length, listings } };
    },
  );
}
