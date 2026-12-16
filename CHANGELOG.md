# Changelog

All notable changes to the Tulimoa MCP server (https://mcp.tulimoa.com/mcp).

## Unreleased

### Install
- Plugin marketplace for Claude Code (`.claude-plugin/marketplace.json`) with the plugin `tulimoa` in `plugins/tulimoa/`: the remote server plus the existing skill. Install with `/plugin marketplace add Tulimoa/tulimoa-mcp` and `/plugin install tulimoa@tulimoa`.
- Gemini CLI extension (`gemini-extension.json`): `gemini extensions install https://github.com/Tulimoa/tulimoa-mcp`.
- README section "Install" with one-liners for Claude Code, Codex CLI, Gemini CLI, VS Code, Cursor, Claude connectors and a generic configuration.
- `scripts/check-version.mjs` also checks the plugin and the extension.

### Read tools
- "MCP" follows Tulimoa's checker, the same rule as tulimoa.com: a listing counts as having an MCP server when the checker found one. The founder's answer alone counts only while that check is still open; when the checker found no MCP server, the listing is not labelled MCP. This applies to `agent.label`, the `agent_access` filter of `search_listings`, `get_listing` and `compare_listings`.
- `get_listing` returns `agent.mcp_url` only for listings that count as MCP, like the MCP card on the listing page.

## 2.0.0 (2026-12-15)

### Sign-in
- Sign-in follows the MCP authorization spec 2026-07-28 and still serves clients on 2025-06-18 and 2025-11-25.
- Lazy authentication: reading never needs a sign-in. A call to `submit_listing`, `edit_listing` or `my_listings` without a sign-in now gets HTTP 401 with a `WWW-Authenticate` challenge (`resource_metadata`, `scope="listings:write"`), so MCP clients start the sign-in on their own.
- An invalid or expired access token gets HTTP 401 `invalid_token` on every request, so clients refresh it. A sign-in without the needed permission gets HTTP 403 `insufficient_scope`.
- One scope: `listings:write` ("See, submit and edit your Tulimoa listings"). The old `write` scope still counts.
- Protected resource metadata at `/.well-known/oauth-protected-resource/mcp` and at the root, with `scopes_supported`, `resource_name` and `resource_documentation`, cached for an hour.
- CORS exposes `WWW-Authenticate` so browser-based clients can read the challenge.
- Revoking all sessions takes effect within a minute: the server compares each token with the account's current token epoch.
- Removed the internal identity header of the former gateway.

### Tools
- New read tools without sign-in: `get_score`, `get_reviews`, `top_listings`, `compare_listings`, `get_method`, `start_submission`. `search_listings`, `get_listing` and `list_categories` follow the current score model and return the `tulimoa_url`.
- `submit_listing` now runs the same submission as the form on tulimoa.com: same fields and limits, owner proof, AI check and the review queue. It needs the current Terms accepted on tulimoa.com and offers only the free route. No badge.
- `edit_listing` changes a listing of the user or their team the same way as the dashboard. Changes to a live listing wait for review.
- New `my_listings`: the user's listings with status, score and dashboard link.
- Every tool declares annotations (`readOnlyHint`, `destructiveHint`, `idempotentHint`, `openWorldHint`) and `_meta.securitySchemes`.

### Server
- `serverInfo` carries title, description, website and icons, and `initialize` returns instructions for agents.
- `tools.listChanged` is false: the catalog changes only with a release.
- One version constant (`src/version.ts`); `scripts/check-version.mjs` fails when `package.json`, `server.json` or the skill disagree.
- Removed the gateway registry file and skill, and two unused SDK dependencies.

## 1.5.0 (2026-11-02)

- `submit_listing` and `edit_listing` with the fields of the former web form, release channel `mcp`.
