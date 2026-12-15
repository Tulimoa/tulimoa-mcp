// edit_listing (2.0.0): eine Aenderung an einem eigenen Listing oder einem Listing des Teams, auf demselben Weg wie das
// Dashboard. Der Worker ruft mit dem Dienstschluessel public.mcp_change_listing(p_user, p_slug, p) (Vertrag C3). Die
// Funktion prueft Konto, Zugehoerigkeit, Terms und die Grenzen der Felder; an einem live Listing wartet die Aenderung
// auf die Pruefung (listing_changes, Terms 5.5 und 5.7), das Listing zeigt bis dahin den geprueften Stand.
// Antwort: { ok:true, state:'pending_review'|'saved', slug } oder { ok:false, error, field? }.
//
// p traegt dieselben Schluessel wie bei submit_listing, aber nur die uebergebenen: fehlt ein Schluessel, bleibt das Feld,
// wie es ist; "" (bei Listen []) entfernt ein freiwilliges Feld, wie im Formular. Das Logo wird wie beim Einreichen
// geholt und im Ordner des Kontos abgelegt.

import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/server";
import { adminClient, hasWrite } from "../../auth";
import type { Env, McpUser } from "../../types";
import {
  BUSY_TEXT,
  SLUG,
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

const removable = <T extends z.ZodType>(shape: T, what: string) =>
  z.union([shape, z.literal("")]).describe(`${shape.description ?? ""} An empty string removes ${what}.`.trim());

const inputSchema = z.object({
  slug: z
    .string()
    .trim()
    .regex(SLUG, "A slug has lowercase letters, numbers and hyphens.")
    .describe("Slug of the listing to change, from my_listings. It must belong to this account or its team."),
  url: fieldShapes.url.optional().describe("New address of the tool. It must stay on the same domain, because the owner proof is for the domain."),
  name: fieldShapes.name.optional(),
  tagline: fieldShapes.tagline.optional(),
  about: fieldShapes.about.optional(),
  ideal_for: removable(fieldShapes.ideal_for, "it").optional(),
  not_for: removable(fieldShapes.not_for, "it").optional(),
  key_features: z
    .union([fieldShapes.key_features, z.array(z.string()).max(0)])
    .optional()
    .describe("Optional 'What it does': 2 to 6 points of 3 to 120 characters each, 600 in total. An empty list removes it."),
  category: fieldShapes.category.optional(),
  country: fieldShapes.country.optional(),
  pricing: fieldShapes.pricing.optional(),
  changelog: removable(fieldShapes.changelog, "the release notes address").optional(),
  minutes: fieldShapes.minutes.optional(),
  result: fieldShapes.result.optional(),
  way: fieldShapes.way.optional(),
  start: fieldShapes.start.optional(),
  task: fieldShapes.task.optional(),
  sample: fieldShapes.sample.optional(),
  logo_url: fieldShapes.logo_url.optional().describe(`New logo. ${fieldShapes.logo_url.description ?? ""}`.trim()),
});

type Args = z.infer<typeof inputSchema>;

const outputSchema = z.object({
  slug: z.string(),
  state: z
    .enum(["pending_review", "saved"])
    .describe("pending_review: the listing is live and the change waits for a person at Tulimoa to check it. saved: the change is stored."),
  dashboard_url: z.string(),
  tulimoa_url: z.string(),
});

export function registerEditListing(server: McpServer, env: Env, _ctx: ExecutionContext, user: McpUser | null) {
  server.registerTool(
    "edit_listing",
    {
      title: "Change one of your Tulimoa listings",
      description:
        "Change fields of a listing that belongs to the signed-in user or their team, the same way as the Tulimoa dashboard. " +
        "Pass the slug (from my_listings) and only the fields that change; every other field stays as it is. " +
        "On a live listing the change waits for a person at Tulimoa to check it, and the listing shows the last checked version until then. " +
        "The account must have accepted the current Terms on tulimoa.com. Needs the user's Tulimoa sign-in.",
      inputSchema,
      outputSchema,
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
      _meta: WRITE_META,
    },
    async (raw) => {
      const denied = needSignIn(user, hasWrite(user));
      if (denied || !user) return denied ?? fail("sign_in_needed: sign in to your Tulimoa account first.");
      const a = raw as Args;

      if (a.url !== undefined) {
        const host = hostOf(a.url);
        if (!host) return fail(errorText({ error: "invalid", field: "url" }, { action: "edit" }));
        if (notOwnSite(host)) return fail(errorText({ error: "not_own_site" }, { action: "edit" }));
      }

      const { slug, logo_url, ...rest } = a;
      const fields = payloadFrom(rest as unknown as Record<string, unknown>);
      // Nur ein Ausschnitt: way und start koennen schon am Listing stehen, die SQL-Funktion prueft das gegen den Bestand.
      const bad = crossCheck(fields, { partial: true });
      if (bad) return fail(bad);
      if (Object.keys(fields).length === 0 && logo_url === undefined) {
        return fail("invalid_input: nothing to change. Pass at least one field besides slug.");
      }

      if (!env.SUPABASE_SERVICE_ROLE) return fail(BUSY_TEXT.replace("submissions", "changes"));
      const admin = adminClient(env);

      let uploaded: string | null = null;
      const p: Record<string, unknown> = { ...fields };
      if (logo_url !== undefined) {
        const logo = await importLogo(env, admin, user.userId, logo_url);
        if (!logo.ok) return fail(`invalid_input: ${logo.error}`);
        p.logo_url = logo.url;
        uploaded = logo.path;
      }

      const res = await callRpc(admin, "mcp_change_listing", { p_user: user.userId, p_slug: slug, p });
      if (res.missing) {
        await dropLogo(admin, uploaded);
        return fail(BUSY_TEXT.replace("submissions", "changes"));
      }
      const r = res.answer ?? {};
      const state = r.state === "pending_review" || r.state === "saved" ? r.state : null;
      const outcome = outcomeOf(res, () => state !== null);
      if (outcome === "refused") {
        await dropLogo(admin, uploaded);
        return fail(errorText(r, { url: a.url, action: "edit" }));
      }
      // Ausgang offen: die Aenderung kann gespeichert sein und auf das neue Logo zeigen, also nichts zuruecknehmen.
      if (outcome === "unknown" || !state) return fail(UNKNOWN_TEXT);

      const out = typeof r.slug === "string" && SLUG.test(r.slug) ? r.slug : slug;
      const text =
        state === "pending_review"
          ? `Saved the change to "${out}". The listing is live, so the change waits for a person at Tulimoa to check it; ` +
            `until then the listing shows the last checked version. Follow it with my_listings or at ${dashboardUrl(out)}.`
          : `Saved the change to "${out}". Follow the listing with my_listings or at ${dashboardUrl(out)}.`;
      return {
        content: [{ type: "text" as const, text }],
        structuredContent: { slug: out, state, dashboard_url: dashboardUrl(out), tulimoa_url: tulimoaUrl(out) },
      };
    },
  );
}
