// Cloudflare Workers Rate-Limit-Binding (per-colo). Keyed auf IP bzw. einen
// festen Key, also ganz ohne Auth nutzbar.
export interface RateLimiter {
  limit(options: { key: string }): Promise<{ success: boolean }>;
}

export interface Env {
  SUPABASE_URL: string;
  SUPABASE_ANON_KEY: string;
  RL_IP: RateLimiter;
  RL_DB: RateLimiter;
  // Secret (wrangler secret put). Nur fuer die Token-Pruefung (oauth_tokens, user_token_epoch) und die drei
  // Schreib-Tools (RPCs mcp_submit_listing, mcp_change_listing, mcp_my_listings und das Logo im Speicher `logos`).
  // Lokal ohne .dev.vars fehlt er: Dann gilt jeder Token als nicht pruefbar (siehe gate.ts).
  SUPABASE_SERVICE_ROLE: string;
}

// Angemeldetes Konto aus einem gueltigen OAuth-Zugangstoken (auth.tulimoa.com, Audience https://mcp.tulimoa.com/mcp).
// Seit 2.0.0 gibt es nur diesen Weg; der interne Gateway-Header ist entfernt.
export interface McpUser {
  userId: string;
  scopes: string[];
  via: "oauth";
}
