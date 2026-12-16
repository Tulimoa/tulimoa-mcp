# Tulimoa MCP Server

A remote [Model Context Protocol](https://modelcontextprotocol.io) server for [Tulimoa](https://tulimoa.com), the directory of AI tools and MCP servers that Tulimoa checks and scores from 0 to 10. Agents can search and compare tools without an account. With a sign-in, they can submit and edit the user's own listing.

- **Endpoint:** `https://mcp.tulimoa.com/mcp`
- **Transport:** Streamable HTTP, stateless
- **Protocol versions:** 2025-06-18, 2025-11-25 and 2026-07-28
- **Sign-in:** none for reading; OAuth 2.1 with the scope `listings:write` for the three account tools
- **Docs:** https://tulimoa.com/docs/mcp-server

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

## Connect

Add the server to your MCP client as a remote server. A generic configuration:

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
```

GitHub runs `npm ci`, the type check and the version check on every push and pull request (`.github/workflows/ci.yml`). The vendor check needs the site repo and only runs locally.

The account tools need the secret `SUPABASE_SERVICE_ROLE` (in `.dev.vars` locally). Without it, reading still works and the account tools answer "busy".

The `clawhub-skill/` folder holds the skill that describes this server for skill directories.

## License

[MIT](./LICENSE)
