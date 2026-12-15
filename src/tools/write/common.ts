// Gemeinsames fuer die drei Schreib-Tools (submit_listing, edit_listing, my_listings).
//
// Alle drei laufen "direkt als das Konto" (Entscheid 15.12.): Der Worker ruft mit dem Dienstschluessel eine
// SECURITY-DEFINER-Funktion, die als das angemeldete Konto dieselbe Logik wie die Website ausfuehrt (Vertrag C3):
//   mcp_submit_listing(p_user, p)        -> submit_listing(p) des Formulars, submitted_via='mcp', nur Gratis-Weg
//   mcp_change_listing(p_user, p_slug, p) -> Aenderung wie im Dashboard, live wartet sie auf die Pruefung
//   mcp_my_listings(p_user)               -> eigene und Team-Listings
// Die Schluessel von p und die Grenzen sind die von tulimoa-astro/src/pages/api/submissions.ts und
// public.submit_listing (Stand 15.12.). Die Listen unten muessen mit tulimoa-astro/src/lib/catalog.ts uebereinstimmen.

import { z } from "zod";
import type { SupabaseClient } from "@supabase/supabase-js";
import { WRITE_SCOPE } from "../../auth";
import { signInChallengeValue } from "../../gate";
import type { McpUser } from "../../types";

export const SITE = "https://tulimoa.com";
export const DASHBOARD = "https://dashboard.tulimoa.com";
export const CONSENT_URL = `${DASHBOARD}/consent`;

export const dashboardUrl = (slug: string) => `${DASHBOARD}/tools/${slug}`;
export const tulimoaUrl = (slug: string) => `${SITE}/directory/${slug}`;
export const submitUrl = (url: string) => `${SITE}/submit?url=${encodeURIComponent(url)}`;

/** _meta der Schreib-Tools: Anmeldung mit listings:write (fuer Clients, die securitySchemes lesen). */
export const WRITE_META = { securitySchemes: [{ type: "oauth2", scopes: [WRITE_SCOPE] }] };

export const SLUG = /^[a-z0-9][a-z0-9-]{0,79}$/;

// ── Feste Listen (tulimoa-astro/src/lib/catalog.ts) ─────────────────────────

export const CATEGORY_IDS = [
  "developer-tools", "ai-infra", "sales-crm", "marketing", "productivity", "data-analytics", "finance-accounting",
  "customer-support", "hr-recruiting", "design-creative", "security-privacy", "communication", "commerce-payments",
  "automation-nocode", "other",
] as const;

export const PRICING_MODELS = ["free", "freemium", "paid", "lifetime"] as const;

export const COUNTRY_CODES = [
  "AR", "AU", "AT", "BE", "BR", "BG", "CA", "CL", "CN", "CO", "HR", "CY", "CZ", "DK", "EG", "EE",
  "FI", "FR", "DE", "GR", "HK", "HU", "IS", "IN", "ID", "IE", "IL", "IT", "JP", "LV", "LI", "LT",
  "LU", "MY", "MT", "MX", "MA", "NL", "NZ", "NG", "NO", "PE", "PH", "PL", "PT", "RO", "SA", "RS",
  "SG", "SK", "SI", "ZA", "KR", "ES", "SE", "CH", "TW", "TH", "TR", "UA", "AE", "GB", "US", "VN",
] as const;

export const WAYS = ["mcp", "api", "browser"] as const;

// ── Eigene Website (tulimoa-astro/src/lib/ownership.ts SHARED_HOSTS + src/lib/scan.ts STORE_HOSTS) ─────────────

const SHARED_HOSTS = [
  "vercel.app", "netlify.app", "github.io", "gitlab.io", "pages.dev", "workers.dev", "herokuapp.com", "onrender.com",
  "fly.dev", "railway.app", "web.app", "firebaseapp.com", "appspot.com", "azurewebsites.net", "cloudfront.net",
  "amplifyapp.com", "framer.website", "framer.app", "framer.ai", "webflow.io", "carrd.co", "notion.site", "super.site",
  "replit.app", "repl.co", "lovable.app", "bolt.host", "wixsite.com", "squarespace.com", "myshopify.com", "gitbook.io",
  "substack.com", "medium.com", "beehiiv.com", "ghost.io", "hashnode.dev", "softr.app", "glide.page", "bubbleapps.io",
  "streamlit.app", "hf.space", "huggingface.co", "github.com", "gitlab.com", "gumroad.com", "linktr.ee", "bio.link",
];
const STORE_HOSTS = [
  "apps.apple.com", "play.google.com", "chromewebstore.google.com", "chrome.google.com", "addons.mozilla.org",
  "marketplace.visualstudio.com", "apps.shopify.com", "appsource.microsoft.com", "npmjs.com", "pypi.org",
];

/** Host ohne www. und ohne Punkt am Ende, klein. null bei keiner http(s)-Adresse (wie hostOf der Website). */
export function hostOf(url: string): string | null {
  try {
    const u = new URL(url.trim());
    if (u.protocol !== "https:" && u.protocol !== "http:") return null;
    return u.hostname.toLowerCase().replace(/^www\./, "").replace(/\.$/, "") || null;
  } catch {
    return null;
  }
}

/** Keine eigene Website: Gratis-Subdomain, Plattform oder Laden (notOwnSite der Website). */
export function notOwnSite(host: string): boolean {
  const h = host.toLowerCase().replace(/^www\./, "");
  return [...SHARED_HOSTS, ...STORE_HOSTS].some((s) => h === s || h.endsWith("." + s));
}

// ── Texte normalisieren wie /api/submissions ────────────────────────────────

/** Einzeilig: ohne Rand, jede Folge von Leerraum ein Leerzeichen. */
export const oneLine = (s: string): string => s.replace(/\s+/g, " ").trim();

/** "What it does": Listenzeichen und Leerraum am Zeilenanfang weg, leere Punkte weg (lib/points.ts). */
export function pointLines(points: string[]): string[] {
  return points
    .flatMap((p) => p.split(/\r\n|\r|\n/))
    .map((l) => l.replace(/^[\s*•-]+/, "").replace(/\s+/g, " ").trim())
    .filter(Boolean);
}

const isHttpUrl = (v: string) => {
  try {
    const u = new URL(v);
    return u.protocol === "https:" || u.protocol === "http:";
  } catch {
    return false;
  }
};

// ── Eingabefelder (dieselben Grenzen wie submit.astro und public.submit_listing) ──

export const fieldShapes = {
  url: z
    .string()
    .trim()
    .max(300)
    .regex(/^https:\/\/[A-Za-z0-9.-]+([/?#]\S*)?$/, "Must be an https address of the tool's own website.")
    .describe("The address of the tool: its own website over https, the page where a new user starts."),
  name: z.string().trim().min(1).max(60).describe("Name of the tool, 1 to 60 characters."),
  tagline: z
    .string()
    .trim()
    .min(20)
    .max(90)
    .describe("Short line, one sentence on every card: 20 to 90 characters."),
  about: z
    .string()
    .trim()
    .min(250)
    .max(600)
    .describe("Description of what the tool does: 250 to 600 characters, in English."),
  ideal_for: z
    .string()
    .trim()
    .min(20)
    .max(280)
    .describe("Optional: who the tool is ideal for, one line of 20 to 280 characters."),
  not_for: z
    .string()
    .trim()
    .min(20)
    .max(280)
    .describe("Optional: who the tool is not for, one line of 20 to 280 characters."),
  key_features: z
    .array(z.string().trim().min(3).max(120))
    .min(2)
    .max(6)
    .describe("Optional 'What it does': 2 to 6 points of 3 to 120 characters each, 600 characters in total."),
  category: z.enum(CATEGORY_IDS).describe("One category id. list_categories shows the labels."),
  country: z.enum(COUNTRY_CODES).describe("ISO 3166-1 alpha-2 code of the company's country, from the list of the web form."),
  pricing: z.enum(PRICING_MODELS).describe("Pricing model: free, freemium (free plan and paid plans), paid or lifetime (one-time price)."),
  changelog: z
    .string()
    .trim()
    .max(300)
    .refine(isHttpUrl, "Must be an http(s) address.")
    .describe("Optional release notes: a changelog page, a feed or releases. One dated entry in the last 90 days is worth 1.0 point."),
  minutes: z
    .number()
    .int()
    .min(1)
    .max(15)
    .describe("The first wow promise: in how many minutes (1 to 15) a new user has the result."),
  result: z
    .string()
    .trim()
    .min(10)
    .max(120)
    .describe(
      "The result a new user has after those minutes, 10 to 120 characters, such as 'a receipt for every past payment of your wallet'. " +
        "Something to keep that a stranger can check; an account, a login, a dashboard or a connection is not a result.",
    ),
  way: z
    .enum(WAYS)
    .describe("How an agent gets in for the test: mcp (over MCP), api (over an API) or browser (only in the browser; a person at Tulimoa runs it by hand)."),
  start: z
    .string()
    .trim()
    .max(300)
    .refine(isHttpUrl, "Must be an http(s) address.")
    .describe("Where the test starts: the MCP endpoint, the API docs or the page where a new user signs up."),
  task: z
    .string()
    .trim()
    .max(400)
    .describe("Optional task for the test agent, like a note to a colleague, up to 400 characters. No task, no test: the score then stays lower until a task is added."),
  sample: z.string().trim().max(200).describe("Optional sample input for the test, such as a wallet address, up to 200 characters."),
  logo_url: z
    .string()
    .trim()
    .max(1000)
    .describe(
      "Public https address of the logo: PNG, JPEG or WebP, at most 2 MB, a square icon of at least 64 px works best. " +
        "Tulimoa downloads it once and stores it with the listing.",
    ),
};

/** Die Werte fuer p: nur gesetzte Felder, normalisiert wie /api/submissions. */
export function payloadFrom(a: Record<string, unknown>): Record<string, unknown> {
  const p: Record<string, unknown> = {};
  const str = (k: string) => (typeof a[k] === "string" ? (a[k] as string) : undefined);
  for (const k of ["url", "about", "category", "country", "pricing", "changelog", "way", "start", "task"]) {
    const v = str(k);
    if (v !== undefined) p[k] = v.trim();
  }
  for (const k of ["name", "tagline", "ideal_for", "not_for", "result", "sample"]) {
    const v = str(k);
    if (v !== undefined) p[k] = oneLine(v);
  }
  if (typeof a.minutes === "number") p.minutes = String(a.minutes);
  if (Array.isArray(a.key_features)) p.key_features = pointLines(a.key_features as string[]).join("\n");
  return p;
}

/**
 * Pruefungen, die zod nicht ausdruecken kann. Fehlertext oder null.
 * partial: p ist nur ein Ausschnitt (edit_listing). Dann entfaellt die Regel "Aufgabe braucht way und start", weil
 * die fehlenden Testfelder schon am Listing stehen koennen; mcp_change_listing prueft sie gegen die gespeicherten Werte.
 */
export function crossCheck(p: Record<string, unknown>, opts: { partial?: boolean } = {}): string | null {
  if (typeof p.key_features === "string" && p.key_features) {
    const pts = (p.key_features as string).split("\n");
    if (pts.length < 2 || pts.length > 6) return "invalid_input: key_features needs 2 to 6 points.";
    if ((p.key_features as string).length > 600) return "invalid_input: key_features is longer than 600 characters in total.";
  }
  if (!opts.partial && typeof p.task === "string" && p.task && (!p.way || !p.start)) {
    return "invalid_input: a test task needs way and start as well.";
  }
  return null;
}

// ── Ergebnisse ──────────────────────────────────────────────────────────────

export type ToolResult = {
  content: { type: "text"; text: string }[];
  isError?: boolean;
  structuredContent?: Record<string, unknown>;
  _meta?: Record<string, unknown>;
};

export function fail(text: string, meta?: Record<string, unknown>): ToolResult {
  return { content: [{ type: "text", text }], isError: true, ...(meta ? { _meta: meta } : {}) };
}

/**
 * Zweite Linie hinter dem Tor: ohne Konto oder ohne listings:write gar nicht erst arbeiten. Mit dem Hinweis
 * mcp/www_authenticate, den manche Clients aus dem Tool-Ergebnis lesen.
 */
export function needSignIn(user: McpUser | null, writer: boolean): ToolResult | null {
  if (user && writer) return null;
  return fail(
    user
      ? "sign_in_needed: this sign-in does not include the listings:write permission. Sign in to Tulimoa again and allow it."
      : "sign_in_needed: sign in to your Tulimoa account first. Your MCP client asks for it when this tool is called.",
    { "mcp/www_authenticate": [signInChallengeValue()] },
  );
}

/** Funktion fehlt noch (Migration nicht eingespielt): 42883 aus Postgres, PGRST202 aus PostgREST. */
export function isMissingFunction(error: { code?: string; message?: string } | null): boolean {
  return !!error && (error.code === "42883" || error.code === "PGRST202");
}

export type RpcAnswer = { ok?: boolean; error?: string; field?: string; slug?: string; [k: string]: unknown };

/**
 * Ergebnis eines RPC-Aufrufs.
 *   missing: die Funktion fehlt noch (Migration nicht eingespielt), es ist nichts passiert.
 *   failed:  keine verwertbare Erfolgsantwort.
 *   unknown: ob die Funktion gelaufen ist und geschrieben hat, wissen wir nicht (Netzfehler, Abbruch, Zeitueberschreitung
 *            am Gateway, unlesbare Antwort). Dann darf der Aufrufer nichts zuruecknehmen (kein dropLogo), sonst zeigt ein
 *            vielleicht angelegtes Listing auf ein geloeschtes Logo.
 * Eine empfangene PostgREST-Fehlerantwort und eine Antwort mit ok:false sind bekannte Fehlschlaege (unknown=false).
 */
export type RpcResult = { answer: RpcAnswer | null; missing: boolean; failed: boolean; unknown: boolean };

// Gateway-Zeitueberschreitung (504, Cloudflare 524) ohne PostgREST-Fehlercode: die Anfrage kann trotzdem durchgelaufen sein.
const GATEWAY_TIMEOUT = new Set([504, 524]);

export async function callRpc(admin: SupabaseClient, fn: string, args: Record<string, unknown>): Promise<RpcResult> {
  try {
    const { data, error, status } = await admin.rpc(fn, args);
    if (error) {
      if (isMissingFunction(error)) return { answer: null, missing: true, failed: false, unknown: false };
      // postgrest-js faengt Netzfehler und Abbrueche selbst ab und meldet sie mit status 0: keine Antwort erhalten.
      const noAnswer = status === 0 || (GATEWAY_TIMEOUT.has(status) && !error.code);
      console.error(`[${fn}] rpc${noAnswer ? " (no answer)" : ""}:`, status, error.code, error.message);
      return { answer: null, missing: false, failed: true, unknown: noAnswer };
    }
    const answer = data && typeof data === "object" && !Array.isArray(data) ? (data as RpcAnswer) : null;
    // Antwort ohne lesbares Objekt: die Funktion ist gelaufen, ihr Ergebnis aber unbekannt.
    if (answer === null) {
      console.error(`[${fn}] rpc: unreadable answer`, status);
      return { answer: null, missing: false, failed: true, unknown: true };
    }
    return { answer, missing: false, failed: false, unknown: false };
  } catch (err) {
    console.error(`[${fn}] rpc threw:`, err instanceof Error ? err.message : String(err));
    return { answer: null, missing: false, failed: true, unknown: true };
  }
}

/**
 * Ausgang eines Schreib-RPC fuer submit_listing und edit_listing:
 *   "ok":      Erfolgsantwort mit allen erwarteten Feldern (done prueft sie).
 *   "refused": sicher nicht geschrieben: PostgREST-Fehler oder die Funktion hat abgelehnt (ok ungleich true).
 *   "unknown": Ausgang offen, auch bei ok:true mit fehlenden Feldern (geschrieben, aber nicht bestaetigt).
 */
export function outcomeOf(res: RpcResult, done: (a: RpcAnswer) => boolean): "ok" | "refused" | "unknown" {
  if (res.unknown) return "unknown";
  if (res.failed || !res.answer) return "refused";
  if (res.answer.ok !== true) return "refused";
  return done(res.answer) ? "ok" : "unknown";
}

// Was ein Feld verlangt, fuer die Fehlermeldung bei invalid + field (Namen wie in p).
const FIELD_HINTS: Record<string, string> = {
  url: "the https address of the tool's own website, at most 300 characters",
  name: "1 to 60 characters",
  tagline: "20 to 90 characters",
  about: "250 to 600 characters (an existing listing may keep a shorter text, but never below 80)",
  ideal_for: "20 to 280 characters, or leave it out",
  not_for: "20 to 280 characters, or leave it out",
  key_features: "2 to 6 points of 3 to 120 characters, 600 in total",
  category: "one of the category ids",
  country: "a two-letter country code from the list",
  pricing: "free, freemium, paid or lifetime",
  changelog: "an http(s) address of the release notes, at most 300 characters",
  minutes: "a whole number from 1 to 15",
  result: "10 to 120 characters",
  way: "mcp, api or browser",
  start: "an http(s) address, at most 300 characters",
  task: "at most 400 characters",
  test: "a task needs way and start as well",
  sample: "at most 200 characters",
  logo: "a logo is needed: pass logo_url with a PNG, JPEG or WebP of at most 2 MB",
  speed: "only the free route is possible over MCP; the launch package is chosen on tulimoa.com",
  slug: "the slug of one of your listings, from my_listings",
};

/** Fehlercode einer RPC-Antwort als Text fuer den Agenten. `url` nur fuer den Hinweis zum Inhabernachweis. */
export function errorText(a: RpcAnswer, ctx: { url?: string; action: "submit" | "edit" | "list" }): string {
  const code = typeof a.error === "string" ? a.error : "server";
  const slug = typeof a.slug === "string" && SLUG.test(a.slug) ? a.slug : null;
  const field = typeof a.field === "string" && /^[a-z_]{1,30}$/.test(a.field) ? a.field : null;
  switch (code) {
    case "consent_needed":
      return `consent_needed: Accept the Tulimoa Terms once at ${CONSENT_URL}, then try again.`;
    case "no_account":
      return "no_account: there is no Tulimoa account for this sign-in. Sign in once at https://tulimoa.com, then try again.";
    case "not_authenticated":
      return "sign_in_needed: sign in to your Tulimoa account first.";
    case "owner_unproven": {
      const host = ctx.url ? hostOf(ctx.url) : null;
      return (
        `owner_unproven: Tulimoa could not confirm that this account owns ${host ?? "this website"}. ` +
        "The owner proof is one of these: the account's email address is on the tool's domain, a link sent to an address on that domain was clicked, " +
        "or the account is an agency account. " +
        (ctx.url
          ? `To prove it, start at ${submitUrl(ctx.url)} and follow the owner step, then try again.`
          : "Start at https://tulimoa.com/submit and follow the owner step, then try again.")
      );
    }
    case "invalid":
      return field
        ? `invalid_input: the field "${field}" is not valid: ${FIELD_HINTS[field] ?? "check the value"}.`
        : "invalid_input: a value is not valid.";
    case "not_own_site":
      return "not_own_site: Tulimoa lists tools with their own website, not a page on a marketplace, an app store, a free subdomain or a link-in-bio service.";
    case "listed":
      return slug
        ? `listed: this website is on Tulimoa already: ${tulimoaUrl(slug)}. If it is your tool, write to hello@tulimoa.com and we move the listing to your account.`
        : "listed: this website is on Tulimoa already. If it is your tool, write to hello@tulimoa.com and we move the listing to your account.";
    case "own_listed":
      return slug
        ? `own_listed: you listed this website already as "${slug}". Use edit_listing with slug "${slug}" to change it.`
        : "own_listed: you listed this website already. Use my_listings to find it and edit_listing to change it.";
    case "domain_changed":
      return "domain_changed: a listing keeps its domain, because the owner proof is for the domain. Write to hello@tulimoa.com if your tool moved.";
    case "quota":
      return "quota: this account has reached its limit (at most 2 listings per account and 5 submissions a day). Agencies with more clients write to hello@tulimoa.com.";
    case "rate_limit":
      return "rate_limit: too many submissions in a short time. Try again later.";
    case "paused":
      return "paused: submissions are paused right now. Try again in a few days.";
    case "frozen":
      return "frozen: listings cannot be changed right now. Try again in a few days.";
    case "held":
      return "held: this listing has a change that waits for review and cannot take another one right now. Try again after it is checked.";
    case "forbidden":
    case "not_found":
      return "not_found: no listing with that slug belongs to this account or its team. my_listings shows your listings.";
    case "nothing":
    case "no_changes":
      return "invalid_input: nothing to change. Pass at least one field.";
    default:
      return `server: something went wrong on our side while trying to ${ctx.action === "submit" ? "submit" : ctx.action === "edit" ? "save the change" : "read your listings"}. Try again later or write to hello@tulimoa.com.`;
  }
}

export const BUSY_TEXT = "busy: submissions over MCP open shortly. Until then, submit at https://tulimoa.com/submit.";

/** Ausgang offen (Netzfehler, Zeitueberschreitung): nicht noch einmal blind senden, erst nachsehen. */
export const UNKNOWN_TEXT = "busy: we could not confirm the result. Check my_listings before you try again.";
