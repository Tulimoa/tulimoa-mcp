// Schreibt lhm.plugin.json fuer den LobeHub-Marktplatz (Eintrag tulimoa-tulimoa-mcp), so wie es
// "lhm plugin init --url" aus @lobehub/market-cli 0.3.0 tun wuerde: Werkzeuge, Ressourcen und Prompts kommen aus
// tools/list, resources/list, resources/templates/list und prompts/list des laufenden Servers, Version, Titel,
// Beschreibung und Website aus serverInfo. Name, Symbol und Schlagwoerter sind hier fest, damit der Eintrag bei
// LobeHub so heisst wie bisher. Nach jeder Aenderung an Werkzeugen neu erzeugen und mit "lhm plugin update" hochladen.
// Aufruf: node scripts/lhm-manifest.mjs [URL]   (Standard https://mcp.tulimoa.com/mcp)
import { writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const endpoint = process.argv[2] ?? "https://mcp.tulimoa.com/mcp";

let session = null;
let nextId = 0;
async function rpc(method, params, notification = false) {
  const body = notification ? { jsonrpc: "2.0", method, params } : { jsonrpc: "2.0", id: ++nextId, method, params };
  const headers = { "Content-Type": "application/json", Accept: "application/json, text/event-stream", "User-Agent": "tulimoa-lhm-manifest" };
  if (session) headers["Mcp-Session-Id"] = session;
  const res = await fetch(endpoint, { method: "POST", headers, body: JSON.stringify(body) });
  session = res.headers.get("mcp-session-id") ?? session;
  if (notification) return null;
  const text = await res.text();
  const json = res.headers.get("content-type")?.includes("event-stream")
    ? JSON.parse(text.split("\n").filter((l) => l.startsWith("data:")).map((l) => l.slice(5)).pop())
    : JSON.parse(text);
  if (json.error) throw new Error(`${method}: ${JSON.stringify(json.error)}`);
  return json.result;
}
async function all(method, key) {
  const out = [];
  let cursor;
  do {
    const page = await rpc(method, cursor ? { cursor } : {});
    out.push(...(page[key] ?? []));
    cursor = page.nextCursor;
  } while (cursor);
  return out;
}

const init = await rpc("initialize", { protocolVersion: "2025-11-25", capabilities: {}, clientInfo: { name: "lhm-manifest-generator", version: "1.0.0" } });
await rpc("notifications/initialized", {}, true);
const caps = init.capabilities ?? {};
const info = init.serverInfo ?? {};

const manifest = {
  author: "Tulimoa",
  authorUrl: "https://github.com/Tulimoa",
  cloudEndpoint: endpoint,
  description: info.description,
  homepage: info.websiteUrl ?? "https://tulimoa.com/docs/mcp-server",
  icon: "https://tulimoa.com/brand/mcp-icon-512.png",
  identifier: "tulimoa-tulimoa-mcp",
  name: "Tulimoa MCP Server",
  prompts: caps.prompts ? await all("prompts/list", "prompts") : [],
  resources: caps.resources ? [...(await all("resources/list", "resources")), ...(await all("resources/templates/list", "resourceTemplates"))] : [],
  tags: ["ai-tools", "mcp-servers", "directory", "reviews", "oauth", "streamable-http"],
  tools: caps.tools ? await all("tools/list", "tools") : [],
  version: info.version,
};
for (const field of ["description", "version"]) {
  if (!manifest[field]) throw new Error(`serverInfo has no ${field}`);
}

writeFileSync(join(root, "lhm.plugin.json"), `${JSON.stringify(manifest, null, 2)}\n`);
console.log(`lhm.plugin.json: ${manifest.name} ${manifest.version}, ${manifest.tools.length} tools, ${manifest.resources.length} resources, ${manifest.prompts.length} prompts`);
