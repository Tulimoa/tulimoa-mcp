// Gemeinsames der Lese-Tools: Hinweise (annotations), _meta, feste Fehlertexte, Bausteine der Schemas.
// Fehler haben immer ein festes Präfix (not_found:, invalid_input:, busy:) und einen englischen Hinweis, nie Text der
// Datenbank. Alles hier ist Ausgabe an Agents, darum Englisch und ohne Gedankenstriche.
import { z } from "zod";
import type { CallToolResult } from "@modelcontextprotocol/server";
import type { Env } from "../../types";
import { getCatalog, type Catalog } from "../../data/snapshot";
import { CATEGORIES } from "../../data/vendor/catalog";
import { plain } from "../../data/views";

/** Lese-Tools ändern nichts, liefern bei gleichem Stand dasselbe und greifen nur auf Tulimoa zu. */
export const READ_ANNOTATIONS = {
  readOnlyHint: true,
  destructiveHint: false,
  idempotentHint: true,
  openWorldHint: false,
} as const;

/** Keine Anmeldung nötig (Clients, die securitySchemes je Tool lesen). */
export const READ_META = { securitySchemes: [{ type: "noauth" }] };

export const SLUG_PATTERN = /^[a-z0-9][a-z0-9-]{0,79}$/;
export const slugSchema = z
  .string()
  .regex(SLUG_PATTERN, "Use the slug of a Tulimoa listing: lowercase letters, digits and hyphens, at most 80 characters.")
  .describe("The listing slug, the last part of its tulimoa_url, e.g. 'acme-crm'.");

export const CATEGORY_IDS = CATEGORIES.map((c) => c.id) as [string, ...string[]];

export type ErrorCode = "not_found" | "invalid_input" | "busy";

/** Fehler mit festem Präfix. hint ist ein ganzer englischer Satz. */
export function fail(code: ErrorCode, hint: string): CallToolResult {
  return { content: [{ type: "text", text: `${code}: ${hint}` }], isError: true };
}

export const notFound = (slug: string) =>
  fail("not_found", `No live listing with the slug '${slug}'. Use search_listings to find the right slug. Listings that wait for review are not visible.`);

type Link = { uri: string; name: string; title?: string; description?: string };

/** Erfolg: kurzer Text, Links auf Tulimoa-Seiten (resource_link) und die strukturierten Daten. */
export function ok(structured: Record<string, unknown>, text: string, links: Link[] = []): CallToolResult {
  return {
    content: [
      { type: "text", text: plain(text) },
      ...links.map((l) => ({
        type: "resource_link" as const,
        uri: l.uri,
        name: l.name,
        ...(l.title ? { title: plain(l.title) } : {}),
        ...(l.description ? { description: plain(l.description) } : {}),
        mimeType: "text/html",
      })),
    ],
    structuredContent: structured,
  };
}

/**
 * Holt den Lese-Stand und ruft fn. Lässt er sich nicht laden, busy:. Wirft fn (ein Fehler im Code), ebenfalls busy:,
 * mit Eintrag im Log, aber nie mit dem Fehlertext in der Antwort.
 */
export async function withCatalog(env: Env, ctx: ExecutionContext, tool: string, fn: (c: Catalog) => CallToolResult | Promise<CallToolResult>): Promise<CallToolResult> {
  let c: Catalog;
  try {
    c = await getCatalog(env, ctx);
  } catch {
    return fail("busy", "The Tulimoa directory could not be loaded right now. Try again in a minute.");
  }
  try {
    return await fn(c);
  } catch (e) {
    console.error(`[read] ${tool} failed`, e instanceof Error ? e.stack ?? e.message : String(e));
    return fail("busy", "Something went wrong while reading the Tulimoa directory. Try again in a minute.");
  }
}

// ---------------------------------------------------------------- Bausteine der Ausgabe-Schemas

export const categoryRefSchema = z.strictObject({ id: z.string(), label: z.string() });

export const scoreSummarySchema = z
  .strictObject({
    total: z.number().nullable().describe("Score from 0 to 10, null while the tool is not checked yet."),
    max: z.number(),
    pending: z.number().nullable().describe("Points not checked yet. They are not failed."),
    shown: z.string().describe("The score as the site shows it, e.g. '6.9', or 'No score yet'."),
  })
  .describe("Tulimoa score (model V1).");

export const promiseStateSchema = z
  .enum(["missing", "pending", "kept", "retry"])
  .describe("missing: no promise stated. pending: not tested yet. kept: the test reached the result in time. retry: the last test did not keep it.");

export const promiseSummarySchema = z.strictObject({
  state: promiseStateSchema,
  minutes: z.number().nullable().describe("Minutes the founder promises until the first result."),
  text: z.string().nullable().describe("The result a new user has after those minutes, in the founder's words."),
});

export const listingSummarySchema = z.strictObject({
  slug: z.string(),
  name: z.string(),
  tagline: z.string(),
  category: categoryRefSchema,
  pricing: z.strictObject({ model: z.string().nullable(), label: z.string() }),
  score: scoreSummarySchema,
  promise: promiseSummarySchema,
  agent: z.strictObject({ label: z.string().nullable().describe("'MCP and API', 'MCP', 'API' or null.") }),
  accepted_reviews: z.number().int().describe("Accepted reviews that count for the score (not by the founder or the team)."),
  checked_at: z.string().nullable().describe("Day of the latest check of the website, YYYY-MM-DD."),
  website: z.string().nullable(),
  tulimoa_url: z.string().describe("The listing page on Tulimoa. Always give this link to the user."),
});

const blockSchema = z.strictObject({ label: z.string(), got: z.number(), max: z.number(), pending: z.number() });

export const scoreDetailSchema = z
  .strictObject({
    total: z.number(),
    max: z.number(),
    pending: z.number(),
    version: z.string(),
    computed_at: z.string().nullable(),
    blocks: z.strictObject({ wow: blockSchema, in: blockSchema, agent: blockSchema, trust: blockSchema, active: blockSchema, reviews: blockSchema }),
  })
  .nullable()
  .describe("Score with its six blocks, null while the tool is not checked yet.");

export const promiseDetailSchema = z.strictObject({
  state: promiseStateSchema,
  minutes: z.number().nullable(),
  text: z.string().nullable(),
  measured_seconds: z.number().nullable().describe("Time the test measured until the result, only when kept."),
  path: z.array(z.string()).describe("The way to the result in up to four sentences, only when kept."),
  tested_at: z.string().nullable(),
  run_by: z.string().nullable(),
});

/** Ausgabe einer Zeile für den Kurztext: Name, Score, Link. */
export const shortLine = (i: number, s: { name: string; score: { shown: string }; tulimoa_url: string }) =>
  `${i}. ${s.name}, score ${s.score.shown}, ${s.tulimoa_url}`;
