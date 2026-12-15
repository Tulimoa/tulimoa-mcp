// HTTP-Tor vor createMcpHandler ("lazy authentication", Bericht A2). Laeuft nach dem Rate-Limit fuer jede Anfrage an
// /mcp ausser OPTIONS. Clients starten die Anmeldung nur bei einem HTTP-401 mit WWW-Authenticate; ein 200 mit isError
// startet nichts. Darum faellt die Entscheidung hier, bevor das SDK den Aufruf sieht.
//
// Regeln, in dieser Reihenfolge:
//   0. Koerper ueber 512 KB: 413, ohne weitere Pruefung.
//   1. Authorization-Kopf vorhanden: pruefen (auth.ts). Ungueltig: 401 invalid_token, fuer JEDE Methode, auch Reads,
//      damit Clients ihren Token erneuern. Nicht pruefbar (Datenbank weg): Schreib-Tools 503, sonst anonym weiter.
//   2. Kein gueltiger Token und ein tools/call an ein geschuetztes Tool: 401 invalid_token mit scope="listings:write".
//   3. Gueltiger Token ohne listings:write (oder das alte "write") und ein geschuetzter Aufruf: 403 insufficient_scope.
//   4. Sonst weiter an den Handler. initialize, server/discover, tools/list und die Read-Tools bekommen nie eine
//      Aufforderung zur Anmeldung.
// Massgeblich ist der JSON-RPC-Koerper (einzelne Nachricht oder Batch). Die Kopfzeilen Mcp-Method und Mcp-Name
// (2026-07-28) koennen eine Aufforderung nur hinzufuegen, nie entfernen.
// Die Tools pruefen das Konto selbst noch einmal (zweite Linie).

import type { Env, McpUser } from "./types";
import { PRM_URL, WRITE_SCOPE, hasWrite, verifyAccessToken } from "./auth";

/** Tools, die ein Konto mit listings:write brauchen (Vertrag C1). */
export const PROTECTED_TOOLS: ReadonlySet<string> = new Set(["submit_listing", "edit_listing", "my_listings"]);

const MAX_BODY = 512 * 1024;

export type GateOutcome = { ok: true; user: McpUser | null } | { ok: false; response: Response };

/** Liest hoechstens `max` Bytes. null, wenn der Koerper groesser ist. */
async function readCapped(body: ReadableStream<Uint8Array> | null, max: number): Promise<string | null> {
  if (!body) return "";
  const reader = body.getReader();
  const parts: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > max) {
      await reader.cancel().catch(() => undefined);
      return null;
    }
    parts.push(value);
  }
  const out = new Uint8Array(size);
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.byteLength;
  }
  return new TextDecoder().decode(out);
}

/** Ruft der Koerper (oder ein Teil eines Batches) ein geschuetztes Tool auf? */
function callsProtectedTool(parsed: unknown): boolean {
  const msgs = Array.isArray(parsed) ? parsed : [parsed];
  return msgs.some((m) => {
    if (!m || typeof m !== "object") return false;
    const msg = m as { method?: unknown; params?: unknown };
    if (msg.method !== "tools/call") return false;
    const name = (msg.params as { name?: unknown } | null | undefined)?.name;
    return typeof name === "string" && PROTECTED_TOOLS.has(name);
  });
}

function jsonRpcError(status: number, code: number, message: string, cors: Record<string, string>, extra: Record<string, string> = {}): Response {
  return new Response(JSON.stringify({ jsonrpc: "2.0", id: null, error: { code, message } }), {
    status,
    headers: { ...cors, "Content-Type": "application/json", "Cache-Control": "no-store", ...extra },
  });
}

/** 401 oder 403 mit Bearer-Aufforderung (RFC 6750, RFC 9728 resource_metadata). */
export function challenge(
  status: 401 | 403,
  error: "invalid_token" | "insufficient_scope",
  description: string,
  scope: string | null,
  cors: Record<string, string>,
): Response {
  const parts = [`error="${error}"`, `error_description="${description}"`, `resource_metadata="${PRM_URL}"`];
  if (scope) parts.push(`scope="${scope}"`);
  return new Response(JSON.stringify({ error, error_description: description }), {
    status,
    headers: {
      ...cors,
      "Content-Type": "application/json",
      "Cache-Control": "no-store",
      "WWW-Authenticate": `Bearer ${parts.join(", ")}`,
    },
  });
}

/** Der Wert von WWW-Authenticate fuer "bitte anmelden", auch als Hinweis im Tool-Ergebnis (zweite Linie). */
export function signInChallengeValue(): string {
  return (
    `Bearer error="invalid_token", error_description="Sign in to Tulimoa to submit or edit listings", ` +
    `resource_metadata="${PRM_URL}", scope="${WRITE_SCOPE}"`
  );
}

export async function gate(request: Request, env: Env, cors: Record<string, string>): Promise<GateOutcome> {
  let protectedCall = false;

  if (request.method === "POST") {
    const said = Number(request.headers.get("content-length") ?? "");
    if (Number.isFinite(said) && said > MAX_BODY) {
      return { ok: false, response: jsonRpcError(413, -32600, "Request body too large.", cors) };
    }
    const text = await readCapped(request.clone().body, MAX_BODY);
    if (text === null) return { ok: false, response: jsonRpcError(413, -32600, "Request body too large.", cors) };
    // Kaputtes JSON: Das SDK antwortet mit einem Parse-Fehler; ein Tool laeuft dann nie.
    let parsed: unknown;
    try {
      parsed = JSON.parse(text);
    } catch {
      parsed = undefined;
    }
    protectedCall = callsProtectedTool(parsed);
  }

  // Kopfzeilen (2026-07-28) duerfen eine Aufforderung nur hinzufuegen.
  const headerName = request.headers.get("mcp-name");
  if (request.headers.get("mcp-method") === "tools/call" && headerName && PROTECTED_TOOLS.has(headerName)) {
    protectedCall = true;
  }

  let user: McpUser | null = null;
  const auth = request.headers.get("authorization");
  if (auth !== null && auth.trim() !== "") {
    const check = await verifyAccessToken(env, auth);
    if (check.state === "invalid") {
      return {
        ok: false,
        response: challenge(401, "invalid_token", "The access token is invalid or expired", protectedCall ? WRITE_SCOPE : null, cors),
      };
    }
    if (check.state === "unavailable") {
      if (protectedCall) {
        return {
          ok: false,
          response: jsonRpcError(503, -32000, "busy: the sign-in check is not available right now. Try again in a minute.", cors, {
            "Retry-After": "60",
          }),
        };
      }
    } else {
      user = check.user;
    }
  }

  if (protectedCall && !user) {
    return {
      ok: false,
      response: challenge(401, "invalid_token", "Sign in to Tulimoa to submit or edit listings", WRITE_SCOPE, cors),
    };
  }
  if (protectedCall && !hasWrite(user)) {
    return {
      ok: false,
      response: challenge(
        403,
        "insufficient_scope",
        "Submitting or editing listings needs the listings:write permission",
        WRITE_SCOPE,
        cors,
      ),
    };
  }
  return { ok: true, user };
}
