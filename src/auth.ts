// OAuth fuer tulimoa-mcp 2.0.0 (MCP 2026-07-28, Authorization). Reads bleiben ohne Anmeldung; nur submit_listing,
// edit_listing und my_listings brauchen ein Konto. Die Entscheidung, wann 401 oder 403 kommt, trifft gate.ts; hier
// stehen nur die Konstanten, die Token-Pruefung und der Dienstschluessel-Client.
//
// Token-Pruefung (Bericht A2, Punkt 1): Schema "Bearer", Praefix mcp_at_ und die Form des Auth-Servers
// (tulimoa-auth/src/crypto.ts randomToken: Praefix + base64url von 32 Bytes). Alles andere ist ungueltig, ohne
// Datenbank. Sonst eine Zeile in oauth_tokens mit dem sha256 des Tokens, Audience genau MCP_RESOURCE, nicht
// widerrufen, nicht abgelaufen und token_epoch >= user_token_epoch.epoch (ohne Zeile gilt 1, wie getUserEpoch im
// Auth-Server). Gueltige Ergebnisse merkt sich der Isolate hoechstens 60 Sekunden (nie ueber das Ablaufdatum hinaus).
// Ein Widerruf wirkt damit spaetestens nach einer Minute.

import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type { Env, McpUser } from "./types";

export const MCP_RESOURCE = "https://mcp.tulimoa.com/mcp";
export const AUTH_ORIGIN = "https://auth.tulimoa.com";
export const PRM_URL = "https://mcp.tulimoa.com/.well-known/oauth-protected-resource/mcp";

// Der eine Scope (Vertrag C2). "write" ist der alte Name und zaehlt gleich.
export const WRITE_SCOPE = "listings:write";
const WRITE_SCOPES = new Set([WRITE_SCOPE, "write"]);

// RFC 9728: dieselbe Antwort unter /.well-known/oauth-protected-resource/mcp und unter der Wurzel.
// offline_access steht hier bewusst nicht (Spec: nur Scopes der Ressource).
export const PROTECTED_RESOURCE_METADATA = {
  resource: MCP_RESOURCE,
  authorization_servers: [AUTH_ORIGIN],
  scopes_supported: [WRITE_SCOPE],
  bearer_methods_supported: ["header"],
  resource_name: "Tulimoa",
  resource_documentation: "https://tulimoa.com/docs/mcp-server",
} as const;

const TOKEN_FORMAT = /^mcp_at_[A-Za-z0-9_-]{32,128}$/;
const CACHE_MS = 60_000;
const CACHE_MAX = 1000;

export type TokenCheck =
  | { state: "valid"; user: McpUser }
  | { state: "invalid" }
  // Nicht pruefbar (Datenbank nicht erreichbar oder Dienstschluessel fehlt): kein 401, sonst wuerfen Clients gute
  // Tokens weg. gate.ts antwortet dann bei Schreib-Tools mit 503 und laesst Reads anonym durch.
  | { state: "unavailable" };

// Positiver Cache pro Isolate: Hash -> Konto bis `until`. Nur reine Daten, keine I/O-Objekte.
const positive = new Map<string, { user: McpUser; until: number }>();

export async function sha256Hex(input: string): Promise<string> {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(input));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** Dienstschluessel-Client, ungetypt (oauth_tokens und die mcp_*-RPCs stehen nicht in database.types.ts). Pro Request neu. */
export function adminClient(env: Env): SupabaseClient {
  return createClient(env.SUPABASE_URL, env.SUPABASE_SERVICE_ROLE, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

export function hasWrite(u: McpUser | null): boolean {
  return !!u && u.scopes.some((s) => WRITE_SCOPES.has(s));
}

/** Prueft den Authorization-Kopf. Leerer Kopf zaehlt beim Aufrufer als "kein Kopf". */
export async function verifyAccessToken(env: Env, header: string): Promise<TokenCheck> {
  const m = /^Bearer\s+(\S+)\s*$/i.exec(header.trim());
  if (!m) return { state: "invalid" };
  const token = m[1];
  if (!TOKEN_FORMAT.test(token)) return { state: "invalid" };

  const hash = await sha256Hex(token);
  const now = Date.now();
  const hit = positive.get(hash);
  if (hit) {
    if (hit.until > now) return { state: "valid", user: hit.user };
    positive.delete(hash);
  }

  if (!env.SUPABASE_SERVICE_ROLE) return { state: "unavailable" };

  try {
    const admin = adminClient(env);
    const { data, error } = await admin
      .from("oauth_tokens")
      .select("user_id,scopes,token_epoch,expires_at")
      .eq("token_hash", hash)
      .eq("audience", MCP_RESOURCE)
      .is("revoked_at", null)
      .gt("expires_at", new Date(now).toISOString())
      .maybeSingle();
    if (error) {
      console.error("[auth] token lookup:", error.code, error.message);
      return { state: "unavailable" };
    }
    const row = data as { user_id: string; scopes: string[] | null; token_epoch: number; expires_at: string } | null;
    if (!row) return { state: "invalid" };

    const ep = await admin.from("user_token_epoch").select("epoch").eq("user_id", row.user_id).maybeSingle();
    if (ep.error) {
      console.error("[auth] epoch lookup:", ep.error.code, ep.error.message);
      return { state: "unavailable" };
    }
    const epoch = (ep.data as { epoch: number } | null)?.epoch ?? 1;
    if (row.token_epoch < epoch) return { state: "invalid" };

    const user: McpUser = { userId: row.user_id, scopes: row.scopes ?? [], via: "oauth" };
    const expires = Date.parse(row.expires_at);
    const until = Math.min(now + CACHE_MS, Number.isFinite(expires) ? expires : now + CACHE_MS);
    if (positive.size >= CACHE_MAX) {
      const oldest = positive.keys().next().value;
      if (oldest !== undefined) positive.delete(oldest);
    }
    positive.set(hash, { user, until });
    return { state: "valid", user };
  } catch (err) {
    console.error("[auth] token check failed:", err instanceof Error ? err.message : String(err));
    return { state: "unavailable" };
  }
}
