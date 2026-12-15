import type { McpServer } from "@modelcontextprotocol/server";
import type { Env, McpUser } from "../types";
import { registerReadResources, registerReadTools } from "./read/index";
import { registerSubmitListing } from "./write/submit-listing";
import { registerEditListing } from "./write/edit-listing";
import { registerMyListings } from "./write/my-listings";

// Vertrag C1: neun Read-Tools ohne Anmeldung (src/tools/read/, eigener Baustein), drei Tools mit Anmeldung
// (listings:write). Alle werden immer gelistet; wann eine Anmeldung noetig ist, entscheidet das Tor in gate.ts beim
// Aufruf, die Tools pruefen das Konto ein zweites Mal.
export function registerAllTools(server: McpServer, env: Env, ctx: ExecutionContext, user: McpUser | null) {
  registerReadTools(server, env, ctx);
  registerReadResources(server, env, ctx);
  registerSubmitListing(server, env, ctx, user);
  registerEditListing(server, env, ctx, user);
  registerMyListings(server, env, user);
}
