// submit_listing (2.0.0): eine Einreichung wie das Formular auf tulimoa.com/submit, nur ueber MCP.
//
// Entscheid 15.12. ("direkt als das Konto"): Der Worker ruft mit dem Dienstschluessel public.mcp_submit_listing(p_user, p).
// Die Funktion fuehrt als das angemeldete Konto dieselbe public.submit_listing(p) aus wie /api/submissions: Felder und
// Grenzen, Inhabernachweis, schon gelistet, zwei Listings je Konto, fuenf Einreichungen am Tag, Pause, listing_submissions
// (KI-Einschaetzung, Admin-Queue). Sie prueft vorher die Zustimmung zu den aktuellen Terms (consent_needed), setzt
// rules=true erst danach und markiert das Listing mit submitted_via='mcp'. Kein Launch-Paket, keine Kasse, kein
// Test-Zugang ueber MCP: speed ist immer "free".
//
// Ablauf hier: Konto pruefen (zweite Linie hinter gate.ts), eigene Website, Logo holen und ablegen, RPC, bei sicherem
// Fehler das gerade abgelegte Logo wieder entfernen. Bei offenem Ausgang (Netzfehler, Zeitueberschreitung) bleibt das
// Logo liegen und der Agent soll erst mit my_listings nachsehen.

import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/server";
import { adminClient, hasWrite } from "../../auth";
import type { Env, McpUser } from "../../types";
import {
  BUSY_TEXT,
  UNKNOWN_TEXT,
  WRITE_META,
  callRpc,
  crossCheck,
  dashboardUrl,
  errorText,
  fail,
  fieldShapes,
  hostOf,
  needSignIn,
  notOwnSite,
  outcomeOf,
  payloadFrom,
  tulimoaUrl,
} from "./common";
import { dropLogo, importLogo } from "./logo";

const inputSchema = z.object({
  url: fieldShapes.url,
  name: fieldShapes.name,
  tagline: fieldShapes.tagline,
  about: fieldShapes.about,
  ideal_for: fieldShapes.ideal_for.optional(),
  not_for: fieldShapes.not_for.optional(),
  key_features: fieldShapes.key_features.optional(),
  category: fieldShapes.category,
  country: fieldShapes.country,
  pricing: fieldShapes.pricing,
  changelog: fieldShapes.changelog.optional(),
  minutes: fieldShapes.minutes,
  result: fieldShapes.result,
  way: fieldShapes.way,
  start: fieldShapes.start,
  task: fieldShapes.task.optional(),
  sample: fieldShapes.sample.optional(),
  review: z
    .boolean()
    .describe("Whether the user would like a full review of the tool (true) or not now (false). Ask the user."),
  x_follow: z
    .string()
    .trim()
    .regex(/^@?[A-Za-z0-9_]{1,15}$/, "An X handle has up to 15 letters, numbers or underscores.")
    .optional()
    .describe("Optional X handle of the user (with or without @) for the faster queue: users who follow @florianbaraz on X are looked at first."),
  logo_url: fieldShapes.logo_url,
  fits: z
    .literal(true)
    .describe(
      "true once the user confirms the tool fits the listing rules: an AI tool or a tool agents can use over MCP, an API or a CLI; " +
        "a product with its own website, live and usable now; the user's own product. Not listed: apps only in an app store, " +
        "a marketplace page or link-in-bio as the only website, waitlists or a sales call before the first result, agency websites.",
    ),
});

type Args = z.infer<typeof inputSchema>;

const outputSchema = z.object({
  id: z.string().describe("Listing id."),
  slug: z.string(),
  kind: z.string().nullable().describe("What the submission did, as the database names it (for example new)."),
  status: z.literal("pending").describe("Always pending: nothing goes live before a person at Tulimoa approves it."),
  submitted_via: z.literal("mcp"),
  dashboard_url: z.string().describe("Where the user follows the status: the listing in the Tulimoa dashboard."),
  tulimoa_url: z.string().describe("The public page of the listing once it is live."),
  review_time: z.string().describe("How long the check usually takes. Not guaranteed."),
});

export function registerSubmitListing(server: McpServer, env: Env, _ctx: ExecutionContext, user: McpUser | null) {
  server.registerTool(
    "submit_listing",
    {
      title: "Submit your tool to Tulimoa",
      description:
        "Submit the user's own AI tool or MCP server to Tulimoa, with the same fields and rules as the form at https://tulimoa.com/submit. " +
        "Needs the user's Tulimoa sign-in. Before calling, ask the user for anything you do not know; do not invent the promise. " +
        "The account must have accepted the current Terms on tulimoa.com and must own the website (its email address on the tool's domain, " +
        "or a clicked owner link). The listing starts as pending: an AI check runs first, then a person reviews it, and nothing goes live " +
        "before a person approves it. Usually checked within 30 days, not guaranteed. " +
        "Submitting allows Tulimoa to test the tool the way a new user would, the same as a submission on the web form. " +
        "Only the free route is offered here. " +
        "If the user only wants the link to the web form, use start_submission instead.",
      inputSchema,
      outputSchema,
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
      _meta: WRITE_META,
    },
    async (raw) => {
      const denied = needSignIn(user, hasWrite(user));
      if (denied || !user) return denied ?? fail("sign_in_needed: sign in to your Tulimoa account first.");
      const a = raw as Args;

      const host = hostOf(a.url);
      if (!host) return fail(errorText({ error: "invalid", field: "url" }, { action: "submit" }));
      if (notOwnSite(host)) return fail(errorText({ error: "not_own_site" }, { action: "submit" }));

      const fields = payloadFrom(a as unknown as Record<string, unknown>);
      const bad = crossCheck(fields);
      if (bad) return fail(bad);

      if (!env.SUPABASE_SERVICE_ROLE) return fail(BUSY_TEXT);
      const admin = adminClient(env);

      const logo = await importLogo(env, admin, user.userId, a.logo_url);
      if (!logo.ok) return fail(`invalid_input: ${logo.error}`);

      const p: Record<string, unknown> = {
        ...fields,
        relisting: "",
        access: "",
        speed: "free",
        analysis: false,
        paid_consent: false,
        review: a.review,
        fits: true,
        x_follow: a.x_follow ? a.x_follow.replace(/^@/, "").toLowerCase() : null,
        logo_url: logo.url,
      };

      const res = await callRpc(admin, "mcp_submit_listing", { p_user: user.userId, p });
      if (res.missing) {
        await dropLogo(admin, logo.path);
        return fail(BUSY_TEXT);
      }
      const r = res.answer ?? {};
      const id = typeof r.id === "string" ? r.id : "";
      const slug = typeof r.slug === "string" ? r.slug : "";
      const outcome = outcomeOf(res, () => !!id && !!slug);
      // Ausgang offen: das Listing kann angelegt sein, also das Logo behalten und erst nachsehen lassen.
      if (outcome === "unknown") return fail(UNKNOWN_TEXT);
      if (outcome === "refused") {
        await dropLogo(admin, logo.path);
        return fail(errorText(r, { url: a.url, action: "submit" }));
      }

      const review = "usually within 30 days, not guaranteed";
      const text =
        `Submitted "${oneName(a.name)}" to Tulimoa (slug: ${slug}). The AI check runs first, then a person at Tulimoa reviews it; ` +
        `nothing goes live before a person approves it. It is usually checked within 30 days, but that is not guaranteed. ` +
        `Follow the status with my_listings or at ${dashboardUrl(slug)}.`;
      return {
        content: [{ type: "text" as const, text }],
        structuredContent: {
          id,
          slug,
          kind: typeof r.kind === "string" ? r.kind : null,
          status: "pending" as const,
          submitted_via: "mcp" as const,
          dashboard_url: dashboardUrl(slug),
          tulimoa_url: tulimoaUrl(slug),
          review_time: review,
        },
      };
    },
  );
}

const oneName = (s: string) => s.replace(/\s+/g, " ").trim();
