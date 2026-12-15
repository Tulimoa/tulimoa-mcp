// Die neun Lese-Tools ohne Anmeldung (Vertrag C1 und C5 vom 2026-12-15). Alle lesen denselben Lese-Stand
// (src/data/snapshot.ts, 300 Sekunden), keins schreibt, keins braucht den Dienstschlüssel.
import type { McpServer } from "@modelcontextprotocol/server";
import type { Env } from "../../types";
import { registerSearchTools } from "./search";
import { registerListingTools } from "./listing";
import { registerCompareTool } from "./compare";
import { registerAboutTools } from "./about";

export { registerReadResources } from "./about";

/** Registriert search_listings, get_listing, get_score, get_reviews, top_listings, compare_listings, list_categories,
 *  get_method und start_submission. */
export function registerReadTools(server: McpServer, env: Env, ctx: ExecutionContext): void {
  registerSearchTools(server, env, ctx);
  registerListingTools(server, env, ctx);
  registerCompareTool(server, env, ctx);
  registerAboutTools(server, env, ctx);
}

/** Namen der Lese-Tools, in der Reihenfolge der Registrierung (für Tests und das Tor des Kerns). */
export const READ_TOOL_NAMES = [
  "search_listings",
  "top_listings",
  "get_listing",
  "get_score",
  "get_reviews",
  "compare_listings",
  "list_categories",
  "get_method",
  "start_submission",
] as const;
