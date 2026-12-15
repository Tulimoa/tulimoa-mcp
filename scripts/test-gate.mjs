// Prueft das Tor (src/gate.ts) und die Metadaten gegen einen laufenden Worker, nur lokal:
//   npx wrangler dev --port 8799   (in einem zweiten Terminal)
//   node scripts/test-gate.mjs [http://localhost:8799]
// Schreibt nichts: Geschuetzte Aufrufe enden am Tor (401), bevor ein Tool laeuft. Exit 1 bei einem Fehlschlag.
const BASE = (process.argv[2] ?? process.env.MCP_BASE ?? "http://localhost:8799").replace(/\/+$/, "");
const MCP = `${BASE}/mcp`;
const PV = "2025-06-18";

let failed = 0;
let passed = 0;
function check(name, ok, detail = "") {
  if (ok) {
    passed++;
    console.log(`ok   ${name}`);
  } else {
    failed++;
    console.log(`FAIL ${name}${detail ? `\n     ${detail}` : ""}`);
  }
}

async function post(body, headers = {}) {
  const res = await fetch(MCP, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json, text/event-stream",
      "MCP-Protocol-Version": PV,
      ...headers,
    },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
  const text = await res.text();
  return { res, text, json: parse(text) };
}

/** JSON oder SSE (data:-Zeilen) lesen; bei SSE die letzte Nachricht. */
function parse(text) {
  try {
    return JSON.parse(text);
  } catch {
    const data = text
      .split(/\r?\n/)
      .filter((l) => l.startsWith("data:"))
      .map((l) => l.slice(5).trim())
      .filter(Boolean);
    for (let i = data.length - 1; i >= 0; i--) {
      try {
        return JSON.parse(data[i]);
      } catch {
        /* weiter */
      }
    }
    return null;
  }
}

const init = {
  jsonrpc: "2.0",
  id: 1,
  method: "initialize",
  params: { protocolVersion: PV, capabilities: {}, clientInfo: { name: "gate-test", version: "1.0.0" } },
};
const list = { jsonrpc: "2.0", id: 2, method: "tools/list", params: {} };
const call = (name, args = {}, id = 3) => ({ jsonrpc: "2.0", id, method: "tools/call", params: { name, arguments: args } });
const www = (r) => r.res.headers.get("www-authenticate") ?? "";
// wrangler dev schreibt URLs auf dem Route-Host (mcp.tulimoa.com) in Antwort-Kopfzeilen auf die lokale Adresse um
// (ProxyWorker, rewriteUrlRelatedHeaders). Live steht dort immer https://mcp.tulimoa.com.
const PRM_PATH = "/.well-known/oauth-protected-resource/mcp";
const hasPrm = (h) => h.includes(`resource_metadata="https://mcp.tulimoa.com${PRM_PATH}"`) || h.includes(`resource_metadata="${new URL(BASE).origin}${PRM_PATH}"`);

// 1. initialize ohne Token
{
  const r = await post(init);
  check("initialize without token: 200", r.res.status === 200, `status ${r.res.status} ${r.text.slice(0, 200)}`);
  const info = r.json?.result?.serverInfo ?? {};
  check("serverInfo name/title/version", info.name === "tulimoa" && info.title === "Tulimoa" && /^\d+\.\d+\.\d+$/.test(info.version ?? ""), JSON.stringify(info));
  check("serverInfo icons incl. 512 PNG", (info.icons ?? []).some((i) => String(i.src).endsWith("/brand/mcp-icon-512.png")), JSON.stringify(info.icons));
  check("instructions present", typeof r.json?.result?.instructions === "string" && r.json.result.instructions.includes("sign-in"));
  check("capabilities.tools.listChanged false", r.json?.result?.capabilities?.tools?.listChanged === false, JSON.stringify(r.json?.result?.capabilities));
}

// 2. tools/list ohne Token
{
  const r = await post(list);
  check("tools/list without token: 200", r.res.status === 200, `status ${r.res.status}`);
  const tools = r.json?.result?.tools ?? [];
  for (const name of ["submit_listing", "edit_listing", "my_listings"]) {
    const t = tools.find((x) => x.name === name);
    check(`${name} listed with oauth2 securitySchemes`, !!t && JSON.stringify(t._meta?.securitySchemes) === JSON.stringify([{ type: "oauth2", scopes: ["listings:write"] }]), JSON.stringify(t?._meta));
    check(`${name} has annotations`, !!t && typeof t.annotations?.readOnlyHint === "boolean", JSON.stringify(t?.annotations));
  }
}

// 3. Read-Tool ohne Token: kein 401
{
  const r = await post(call("search_listings", { query: "seo", limit: 1 }));
  check("tools/call search_listings without token: not 401", r.res.status !== 401, `status ${r.res.status}`);
  check("tools/call search_listings without token: no WWW-Authenticate", www(r) === "", www(r));
}

// 4. Geschuetzte Tools ohne Token: 401 mit Aufforderung
for (const name of ["submit_listing", "edit_listing", "my_listings"]) {
  const r = await post(call(name, name === "edit_listing" ? { slug: "does-not-exist" } : {}));
  const h = www(r);
  check(`tools/call ${name} without token: 401`, r.res.status === 401, `status ${r.res.status} ${r.text.slice(0, 200)}`);
  check(`${name} 401 WWW-Authenticate has resource_metadata`, hasPrm(h), h);
  check(`${name} 401 WWW-Authenticate has scope="listings:write"`, h.includes('scope="listings:write"'), h);
  check(`${name} 401 body is invalid_token`, r.json?.error === "invalid_token", r.text.slice(0, 200));
  check(`${name} 401 exposes WWW-Authenticate (CORS)`, (r.res.headers.get("access-control-expose-headers") ?? "").toLowerCase().includes("www-authenticate"));
}

// 5. Ungueltiger Token: 401 invalid_token fuer jede Methode
for (const [label, body] of [["initialize", init], ["tools/list", list], ["search_listings", call("search_listings", {})]]) {
  const r = await post(body, { Authorization: "Bearer mcp_at_invalid" });
  check(`${label} with Bearer mcp_at_invalid: 401`, r.res.status === 401, `status ${r.res.status}`);
  check(`${label} with Bearer mcp_at_invalid: error="invalid_token"`, www(r).includes('error="invalid_token"') && www(r).includes("resource_metadata="), www(r));
}
{
  const r = await post(list, { Authorization: "Basic abc" });
  check("tools/list with a non-Bearer header: 401", r.res.status === 401, `status ${r.res.status}`);
}
{
  // Richtige Form, aber unbekannt: mit Datenbank 401, ohne Dienstschluessel (lokal) 503 bei Schreib-Tools.
  const fake = `mcp_at_${"A".repeat(43)}`;
  const w = await post(call("submit_listing", {}), { Authorization: `Bearer ${fake}` });
  check("submit_listing with unknown well-formed token: 401 or 503", w.res.status === 401 || w.res.status === 503, `status ${w.res.status}`);
  const r = await post(list, { Authorization: `Bearer ${fake}` });
  check("tools/list with unknown well-formed token: 401 (db) or 200 (no db)", r.res.status === 401 || r.res.status === 200, `status ${r.res.status}`);
}

// 6. Batch mit einem geschuetzten Aufruf: 401
{
  const r = await post([list, call("search_listings", {}, 4), call("submit_listing", {}, 5)]);
  check("batch with one protected call: 401", r.res.status === 401, `status ${r.res.status}`);
  check("batch 401 has scope", www(r).includes('scope="listings:write"'), www(r));
}

// 7. Kopfzeilen fuegen eine Aufforderung hinzu, nehmen keine weg
{
  const r = await post(call("search_listings", {}), { "Mcp-Method": "tools/call", "Mcp-Name": "submit_listing" });
  check("Mcp-Name header naming a protected tool adds the challenge: 401", r.res.status === 401, `status ${r.res.status}`);
  const r2 = await post(call("submit_listing", {}), { "Mcp-Method": "tools/call", "Mcp-Name": "search_listings" });
  check("Mcp-Name header cannot remove the challenge: 401", r2.res.status === 401, `status ${r2.res.status}`);
}

// 8. Protected Resource Metadata an beiden Stellen
for (const path of ["/.well-known/oauth-protected-resource/mcp", "/.well-known/oauth-protected-resource"]) {
  const res = await fetch(`${BASE}${path}`);
  const body = await res.json().catch(() => null);
  check(`GET ${path}: 200`, res.status === 200, `status ${res.status}`);
  check(
    `${path} body`,
    body?.resource === "https://mcp.tulimoa.com/mcp" &&
      JSON.stringify(body?.authorization_servers) === JSON.stringify(["https://auth.tulimoa.com"]) &&
      JSON.stringify(body?.scopes_supported) === JSON.stringify(["listings:write"]) &&
      body?.resource_name === "Tulimoa" &&
      body?.resource_documentation === "https://tulimoa.com/docs/mcp-server",
    JSON.stringify(body),
  );
  check(`${path} Cache-Control public, max-age=3600`, (res.headers.get("cache-control") ?? "").includes("max-age=3600"), res.headers.get("cache-control") ?? "");
  check(`${path} CORS`, res.headers.get("access-control-allow-origin") === "*");
}

// 9. OPTIONS gibt WWW-Authenticate frei
{
  const res = await fetch(MCP, {
    method: "OPTIONS",
    headers: { Origin: "https://example.org", "Access-Control-Request-Method": "POST", "Access-Control-Request-Headers": "authorization, content-type" },
  });
  const expose = (res.headers.get("access-control-expose-headers") ?? "").toLowerCase();
  check("OPTIONS /mcp: 2xx", res.status >= 200 && res.status < 300, `status ${res.status}`);
  check("OPTIONS exposes WWW-Authenticate", expose.includes("www-authenticate"), expose);
  check("OPTIONS allows Authorization", (res.headers.get("access-control-allow-headers") ?? "").toLowerCase().includes("authorization"));
}

// 10. Zu grosser Koerper: 413
{
  const big = JSON.stringify({ ...list, params: { pad: "x".repeat(600 * 1024) } });
  const r = await post(big);
  check("body over 512 KB: 413", r.res.status === 413, `status ${r.res.status}`);
}

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
