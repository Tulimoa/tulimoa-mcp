// Prueft, dass alle Stellen dieselbe Version tragen. Quelle ist src/version.ts (VERSION), die serverInfo liest.
// Verglichen werden package.json, server.json, clawhub-skill/tulimoa/SKILL.md (Frontmatter version:),
// clawhub-skill/tulimoa/config.json, das Plugin fuer Claude Code (plugins/tulimoa/.claude-plugin/plugin.json),
// die Erweiterung fuer Gemini CLI (gemini-extension.json), der Eintrag fuer LobeHub (lhm.plugin.json, aus
// scripts/lhm-manifest.mjs) und der oberste Eintrag in CHANGELOG.md.
// Der Marktplatz (.claude-plugin/marketplace.json) traegt absichtlich keine Version im Plugin-Eintrag: Sonst warnt
// "claude plugin validate", und plugin.json gewinnt ohnehin. Steht dort doch eine, muss sie ebenfalls passen.
// Exit 1 bei jeder Abweichung.
// Aufruf: node scripts/check-version.mjs
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const read = (p) => readFileSync(join(root, p), "utf8");

const found = {};
const problems = [];

const src = read("src/version.ts").match(/export const VERSION\s*=\s*"([^"]+)"/);
if (!src) problems.push("src/version.ts: no VERSION constant found");
const want = src?.[1];
found["src/version.ts"] = want;

found["package.json"] = JSON.parse(read("package.json")).version;
found["server.json"] = JSON.parse(read("server.json")).version;
found["clawhub-skill/tulimoa/config.json"] = JSON.parse(read("clawhub-skill/tulimoa/config.json")).version;
found["plugins/tulimoa/.claude-plugin/plugin.json"] = JSON.parse(read("plugins/tulimoa/.claude-plugin/plugin.json")).version;
found["gemini-extension.json"] = JSON.parse(read("gemini-extension.json")).version;
found["lhm.plugin.json"] = JSON.parse(read("lhm.plugin.json")).version;

const market = JSON.parse(read(".claude-plugin/marketplace.json"));
for (const [where, v] of [["version", market.version], ["metadata.version", market.metadata?.version]]) {
  if (v !== undefined) found[`.claude-plugin/marketplace.json (${where})`] = v;
}
for (const entry of market.plugins ?? []) {
  if (entry.version !== undefined) found[`.claude-plugin/marketplace.json (plugin ${entry.name})`] = entry.version;
}

const skill = read("clawhub-skill/tulimoa/SKILL.md").match(/^---\n([\s\S]*?)\n---/);
found["clawhub-skill/tulimoa/SKILL.md"] = skill?.[1].match(/^version:\s*(\S+)\s*$/m)?.[1];

found["CHANGELOG.md (first entry)"] = read("CHANGELOG.md").match(/^##\s+\[?(\d+\.\d+\.\d+)\]?/m)?.[1];

for (const [where, v] of Object.entries(found)) {
  if (!v) problems.push(`${where}: no version found`);
  else if (v !== want) problems.push(`${where}: ${v} (expected ${want})`);
}

if (problems.length) {
  console.error("Version mismatch:");
  for (const p of problems) console.error(`  ${p}`);
  process.exit(1);
}
console.log(`All versions are ${want}: ${Object.keys(found).join(", ")}`);
