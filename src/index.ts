import { createMcpHandler } from "agents/mcp/server";
import { McpServer } from "@modelcontextprotocol/server";
import type { Env, McpUser } from "./types";
import { registerAllTools } from "./tools";
import { PROTECTED_RESOURCE_METADATA } from "./auth";
import { gate } from "./gate";
import { VERSION } from "./version";

// SEP-2549: Katalog + discover sind fuer alle identisch (welches Tool eine Anmeldung braucht, entscheidet das Tor in
// gate.ts erst beim Aufruf), deshalb public/1h. Der Katalog aendert sich nur mit einem Deploy.
const CATALOG_CACHE = { ttlMs: 3_600_000, cacheScope: "public" as const };

const SERVER_INFO = {
  name: "tulimoa",
  title: "Tulimoa",
  version: VERSION,
  description:
    "Search AI tools and MCP servers that Tulimoa checks and scores from 0 to 10. Sign in to submit and edit your own listing.",
  websiteUrl: "https://tulimoa.com/docs/mcp-server",
  icons: [
    { src: "https://tulimoa.com/favicon.svg", mimeType: "image/svg+xml", sizes: ["any"] },
    { src: "https://tulimoa.com/apple-touch-icon.png", mimeType: "image/png", sizes: ["180x180"] },
    { src: "https://tulimoa.com/brand/mcp-icon-512.png", mimeType: "image/png", sizes: ["512x512"] },
  ],
};

// Bericht Server+Daten, Abschnitt 2, plus ein Satz zur Anmeldung (keine Gedankenstriche, keine Fremdnamen).
const INSTRUCTIONS =
  "Tulimoa is a directory of AI tools and MCP servers. Every live listing has a score from 0 to 10 (model V1): " +
  "4 for the First wow (the founder promises: in X minutes you have Y, and Tulimoa tests it), 1 each for Getting in, " +
  "Agent readiness and Trust, 2 for Active, 1 for accepted user reviews. Pending points are not checked yet; they are " +
  "not failed. Lists are ordered by score, equal scores are shuffled once a day, money never changes the order. " +
  "Start with search_listings or top_listings. Use get_listing or get_score for one tool and compare_listings for two " +
  "or three. Always give the user the tulimoa_url. " +
  "submit_listing, edit_listing and my_listings act for the user's own Tulimoa account and need a sign-in, which your " +
  "MCP client asks for the first time one of them is called; start_submission needs none. " +
  "Method: https://tulimoa.com/method";

// Pro Request frischer McpServer (Factory-Modell des v2-Handlers; gleiche Regel wie SDK 1.26+: kein Server-Reuse).
// user ist das schon vom Tor gepruefte Konto (oder null = anonym).
function createServer(env: Env, ctx: ExecutionContext, user: McpUser | null): McpServer {
  const server = new McpServer(SERVER_INFO, {
    capabilities: { tools: { listChanged: false } },
    instructions: INSTRUCTIONS,
    cacheHints: { "tools/list": CATALOG_CACHE, "server/discover": CATALOG_CACHE },
  });
  registerAllTools(server, env, ctx, user);
  return server;
}

const ALLOW_HEADERS = "Content-Type, Accept, Authorization, Mcp-Session-Id, Mcp-Protocol-Version, Mcp-Method, Mcp-Name";
const EXPOSE_HEADERS = "WWW-Authenticate, Mcp-Session-Id";

// Browser-Clients muessen WWW-Authenticate lesen koennen (sonst sehen sie die Aufforderung zur Anmeldung nicht).
const corsHeaders: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET,POST,OPTIONS",
  "Access-Control-Allow-Headers": ALLOW_HEADERS,
  "Access-Control-Expose-Headers": EXPOSE_HEADERS,
  "Access-Control-Max-Age": "86400",
};

const corsOptions = {
  origin: "*",
  methods: "GET,POST,OPTIONS",
  headers: ALLOW_HEADERS,
  exposeHeaders: EXPOSE_HEADERS,
  maxAge: 86400,
};

const PRM_PATHS = new Set(["/.well-known/oauth-protected-resource", "/.well-known/oauth-protected-resource/mcp"]);

function tooManyRequests(): Response {
  return new Response(
    JSON.stringify({
      jsonrpc: "2.0",
      id: null,
      error: { code: -32000, message: "Rate limit exceeded. Please slow down." },
    }),
    { status: 429, headers: { ...corsHeaders, "Content-Type": "application/json", "Retry-After": "60" } },
  );
}

/** Jede Antwort von /mcp traegt die Expose-Kopfzeile, auch wenn der Handler eigene CORS-Werte setzt. */
function withCors(res: Response): Response {
  const out = new Response(res.body, res);
  out.headers.set("Access-Control-Allow-Origin", "*");
  out.headers.set("Access-Control-Expose-Headers", EXPOSE_HEADERS);
  return out;
}

export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(request.url);

    if (request.method === "GET" && url.pathname === "/health") {
      return new Response("ok", { status: 200 });
    }

    if (request.method === "GET" && url.pathname === "/") {
      return Response.redirect("https://tulimoa.com/docs/mcp-server", 302);
    }

    // RFC 9728: Protected Resource Metadata, zuerst unter dem Pfad der Ressource, dann an der Wurzel (beide gleich).
    if (PRM_PATHS.has(url.pathname)) {
      if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: corsHeaders });
      if (request.method !== "GET" && request.method !== "HEAD") {
        return new Response("Method Not Allowed", { status: 405, headers: { ...corsHeaders, Allow: "GET, HEAD, OPTIONS" } });
      }
      return new Response(request.method === "HEAD" ? null : JSON.stringify(PROTECTED_RESOURCE_METADATA), {
        status: 200,
        headers: { ...corsHeaders, "Content-Type": "application/json", "Cache-Control": "public, max-age=3600" },
      });
    }

    if (url.pathname !== "/mcp") {
      return new Response("Not Found", { status: 404, headers: corsHeaders });
    }

    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: corsHeaders });
    }

    // Per-IP-Rate-Limit am MCP-Endpoint. Kein Auth noetig: Key = Client-IP.
    if (request.method === "POST") {
      const ip = request.headers.get("cf-connecting-ip") ?? "unknown";
      const { success } = await env.RL_IP.limit({ key: ip });
      if (!success) return tooManyRequests();
    }

    // Tor (gate.ts): Token pruefen, geschuetzte Tools nur mit Konto und listings:write. Antwortet selbst mit 401, 403,
    // 413 oder 503; sonst geht die Anfrage mit dem Konto (oder anonym) an den Handler.
    const g = await gate(request, env, corsHeaders);
    if (!g.ok) return g.response;

    // Dual-Era (Default legacy:'stateless'): moderne 2026-07-28-Requests UND alte initialize-Clients (2025-06-18,
    // 2025-11-25) laufen ueber denselben Handler; die Factory schliesst env/ctx/user pro Request ein.
    const handler = createMcpHandler(() => createServer(env, ctx, g.user), {
      route: "/mcp",
      corsOptions,
      allowedOriginHostnames: "*", // oeffentlicher Endpoint, Bearer-Tokens statt Cookies; CORS bleibt Wildcard wie bisher
    });
    return withCors(await handler(request, env, ctx));
  },
};
