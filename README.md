# Tulimoa MCP Server

[![MCP Badge](https://lobehub.com/badge/mcp/tulimoa-tulimoa-mcp)](https://lobehub.com/mcp/tulimoa-tulimoa-mcp)

A remote [Model Context Protocol](https://modelcontextprotocol.io) server for [Tulimoa](https://tulimoa.com), the directory of AI tools and MCP servers that Tulimoa checks and scores from 0 to 10. Agents can search and compare tools without an account. With a sign-in, they can submit and edit the user's own listing.

- **Endpoint:** `https://mcp.tulimoa.com/mcp`
- **Transport:** Streamable HTTP, stateless
- **Protocol versions:** 2025-06-18, 2025-11-25 and 2026-07-28
- **Sign-in:** none for reading; OAuth 2.1 with the scope `listings:write` for the three account tools
- **Docs:** https://tulimoa.com/docs/mcp-server

## Install

The server runs remotely: nothing to run on your machine and no API key. Reading works without an account. The three account tools (`submit_listing`, `edit_listing`, `my_listings`) ask for a Tulimoa sign-in the first time one of them is called, see [Sign-in](#sign-in).

### Claude Code

```bash
claude mcp add --transport http tulimoa https://mcp.tulimoa.com/mcp
```

Add `--scope user` to use it in every project. For the account tools, run `/mcp` in a session and sign in.

Or install the plugin, which adds the server and the Tulimoa skill:

```text
/plugin marketplace add Tulimoa/tulimoa-mcp
/plugin install tulimoa@tulimoa
```

On Claude Code 2.1.275 or later, one line does both: `/plugin install tulimoa --marketplace Tulimoa/tulimoa-mcp`.

### Codex CLI

```bash
codex mcp add tulimoa --url https://mcp.tulimoa.com/mcp
codex mcp login tulimoa    # only for the account tools
```

### Gemini CLI

```bash
gemini mcp add --transport http --scope user tulimoa https://mcp.tulimoa.com/mcp
```

Or install the extension from this repository:

```bash
gemini extensions install https://github.com/Tulimoa/tulimoa-mcp
```

### VS Code

- [Install in VS Code](https://vscode.dev/redirect?url=vscode%3Amcp%2Finstall%3F%257B%2522name%2522%253A%2522tulimoa%2522%252C%2522type%2522%253A%2522http%2522%252C%2522url%2522%253A%2522https%253A%252F%252Fmcp.tulimoa.com%252Fmcp%2522%257D)
- [Install in VS Code Insiders](https://vscode.dev/redirect?url=vscode-insiders%3Amcp%2Finstall%3F%257B%2522name%2522%253A%2522tulimoa%2522%252C%2522type%2522%253A%2522http%2522%252C%2522url%2522%253A%2522https%253A%252F%252Fmcp.tulimoa.com%252Fmcp%2522%257D)

Or from a terminal:

```bash
code --add-mcp '{"name":"tulimoa","type":"http","url":"https://mcp.tulimoa.com/mcp"}'
```

### Cursor and Grok Build

Open this install link, or paste it into your browser:

```text
cursor://anysphere.cursor-deeplink/mcp/install?name=tulimoa&config=eyJ1cmwiOiJodHRwczovL21jcC50dWxpbW9hLmNvbS9tY3AifQ%3D%3D
```

Or add the server to `~/.cursor/mcp.json`:

```json
{
  "mcpServers": {
    "tulimoa": {
      "url": "https://mcp.tulimoa.com/mcp"
    }
  }
}
```

### Claude on the web, desktop and mobile

Open [claude.ai/customize/connectors](https://claude.ai/customize/connectors), click **+ Add**, then **Add custom connector**, and enter `https://mcp.tulimoa.com/mcp`. Choose **OAuth** as the sign-in method for the account tools (Claude's OAuth client and automatic registration both work), or **No sign-in** to only read.

### Any other MCP client

Add it as a remote server with this configuration:

```json
{
  "mcpServers": {
    "tulimoa": {
      "type": "http",
      "url": "https://mcp.tulimoa.com/mcp"
    }
  }
}
```

No API key and no header are needed. The client discovers the sign-in on its own when an account tool is called.

## Tools

| Tool | Sign-in | Annotations | What it does |
| --- | --- | --- | --- |
| `search_listings` | none | read-only | Find tools by free text, category, pricing, agent access (MCP or API), promise state, minimum score and data location. Ordered by score. |
| `top_listings` | none | read-only | The highest scores, overall or in one category. |
| `get_listing` | none | read-only | Everything the public page of one tool shows, by slug. |
| `get_score` | none | read-only | The score rows of one tool, the first wow test and what is still missing. |
| `get_reviews` | none | read-only | Accepted user reviews of one tool. |
| `compare_listings` | none | read-only | Two or three tools side by side. |
| `list_categories` | none | read-only | Category ids, labels, intros and counts. |
| `get_method` | none | read-only | How the score works (model V1). |
| `start_submission` | none | read-only | Whether a website is listed already, plus the link to the submit form. |
| `submit_listing` | `listings:write` | write, not destructive | Submit the user's own tool with the same fields and rules as https://tulimoa.com/submit. |
| `edit_listing` | `listings:write` | write, not destructive, idempotent | Change a listing of the user or their team. Changes to a live listing wait for review. |
| `my_listings` | `listings:write` | read-only | The user's listings with status, score and dashboard link. |

Every tool returns `structuredContent` with a declared `outputSchema`, and declares `annotations` and `_meta.securitySchemes`.

### Submitting over MCP

`submit_listing` runs the same submission as the web form, as the signed-in account:

- Same fields and limits: name (1 to 60 characters), short line (20 to 90), description (250 to 600), optional "ideal for" and "not for" (20 to 280), optional "what it does" (2 to 6 points), category, country, pricing, optional release notes, the first wow promise (1 to 15 minutes, a result of 10 to 120 characters), how an agent gets in (`mcp`, `api` or `browser`) and where the test starts, an optional task and sample input, whether a full review is wanted, and a logo (`logo_url`, PNG, JPEG or WebP up to 2 MB, fetched once and stored with the listing).
- The account must have accepted the current Terms on tulimoa.com. If not, the tool answers with the link https://dashboard.tulimoa.com/consent.
- The account must own the website: its email address is on the tool's domain, or a link sent to an address on the domain was clicked. Otherwise the tool explains the owner proof and links to https://tulimoa.com/submit.
- An AI check runs first, then a person reviews the listing. Nothing goes live before a person approves it. Usually checked within 30 days, not guaranteed.
- Only the free route is offered over MCP. There is no payment and no checkout over MCP.
- At most 2 listings per account and 5 submissions a day, as on the website.

## Sign-in

The server uses lazy authentication:

1. `initialize`, `tools/list` and every read tool work without a token.
2. A call to `submit_listing`, `edit_listing` or `my_listings` without a token gets HTTP 401 with
   `WWW-Authenticate: Bearer error="invalid_token", resource_metadata="https://mcp.tulimoa.com/.well-known/oauth-protected-resource/mcp", scope="listings:write"`.
   Your MCP client then opens the Tulimoa sign-in and retries the call.
3. An invalid or expired token gets HTTP 401 `invalid_token` on any request, so the client refreshes it.
4. A token without `listings:write` gets HTTP 403 `insufficient_scope` on an account tool.

Discovery:

- Protected resource metadata (RFC 9728): https://mcp.tulimoa.com/.well-known/oauth-protected-resource/mcp and https://mcp.tulimoa.com/.well-known/oauth-protected-resource
- Authorization server metadata (RFC 8414): https://auth.tulimoa.com/.well-known/oauth-authorization-server

Scopes:

| Scope | Shown as | Meaning |
| --- | --- | --- |
| `listings:write` | See, submit and edit your Tulimoa listings | Needed for `submit_listing`, `edit_listing` and `my_listings`, only for listings of the signed-in account and its team. |
| `offline_access` | Stay signed in | Granted only when the client asks for it. |

Access tokens start with `mcp_at_` and last one hour; refresh tokens start with `mcp_rt_` and rotate on every use. The resource is `https://mcp.tulimoa.com/mcp`. The server never forwards your token anywhere.

## Privacy and support

- Privacy policy: https://tulimoa.com/privacy
- Terms: https://tulimoa.com/terms
- Support: hello@tulimoa.com

## Develop

This repo uses npm. `package-lock.json` is the only lockfile, and `.npmrc` sets `legacy-peer-deps`, the mode the lockfile was made in.

```bash
npm ci                    # installs exactly what package-lock.json says
npm run dev               # wrangler dev (local)
npm run typecheck         # tsc --noEmit
npm run check:version     # all version strings agree
npm run check:vendor      # src/data/vendor matches the site repo next to this one (or pass its path)
npm run verify            # typecheck, check:version and check:vendor
npm run test:gate         # sign-in gate against a running wrangler dev (default http://localhost:8799)
npm run test:read         # read tools against the live database, read only
npm run lhm:manifest      # writes lhm.plugin.json for LobeHub from the live server
```

GitHub runs `npm ci`, the type check and the version check on every push and pull request (`.github/workflows/ci.yml`). The vendor check needs the site repo and only runs locally.

The account tools need the secret `SUPABASE_SERVICE_ROLE` (in `.dev.vars` locally). Without it, reading still works and the account tools answer "busy".

The `clawhub-skill/` folder holds the skill that describes this server for skill directories.

Install files for clients:

- `.claude-plugin/marketplace.json`: the plugin marketplace for Claude Code, with one plugin in `plugins/tulimoa/` (`.claude-plugin/plugin.json` and `.mcp.json`). Its skill `plugins/tulimoa/skills/tulimoa` is a symbolic link to `clawhub-skill/tulimoa`, so both stay one file; Claude Code copies the target when it installs the plugin. Check with `claude plugin validate .`.
- `gemini-extension.json`: the Gemini CLI extension (`httpUrl` is the Gemini name for a streamable HTTP server).
- `lhm.plugin.json`: the listing on the LobeHub marketplace, made by `npm run lhm:manifest` and uploaded with `npx -y @lobehub/market-cli plugin update`.

`npm run check:version` also compares the versions in `plugin.json`, `gemini-extension.json`, `lhm.plugin.json` and, if one is set, `marketplace.json`.

## License

[MIT](./LICENSE)
