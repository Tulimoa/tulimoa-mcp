// T7 list_categories, T8 get_method und T9 start_submission. Dazu die Ressourcen tulimoa://method und
// tulimoa://categories (registerReadResources, wird vom Kern nur bei Bedarf aufgerufen).
import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/server";
import type { Env } from "../../types";
import { categoriesOf, methodMarkdown, methodOut, summaryOf, SITE } from "../../data/views";
import { LISTED, NOT_LISTED } from "../../data/vendor/rules";
import { REVIEW_TIME, REVIEW_TIME_LONG } from "../../data/vendor/checks";
import { OFFERS, usd } from "../../data/vendor/offers";
import { PROMISE_MAX_MINUTES } from "../../data/vendor/model";
import { siteKey } from "../../data/vendor/site-key";
import { getCatalog } from "../../data/snapshot";
import { READ_ANNOTATIONS, READ_META, fail, ok, withCatalog } from "./common";

const categoriesOutput = z.strictObject({
  categories: z.array(
    z.strictObject({
      id: z.string(),
      label: z.string(),
      intro: z.string(),
      count: z.number().int().describe("Live listings in this category."),
      url: z.string().nullable().describe("Category page on Tulimoa, null while the category is empty."),
      indexed: z.boolean().describe("The category page is in search engines (5 listings or more)."),
    }),
  ),
  total_listings: z.number().int(),
});

const tierSchema = z.strictObject({ limit: z.number(), points: z.number(), label: z.string() });
const methodOutput = z.strictObject({
  version: z.string(),
  max: z.number(),
  groups: z.array(z.strictObject({ key: z.string(), label: z.string(), max: z.number() })),
  blocks: z.array(
    z.strictObject({
      key: z.string(),
      group: z.string(),
      label: z.string(),
      max: z.number(),
      intro: z.string(),
      lines: z.array(
        z.strictObject({
          key: z.string(),
          label: z.string(),
          points: z.number(),
          kind: z.enum(["bool", "tier"]),
          help: z.string(),
          unit: z.string().nullable(),
          tiers: z.array(tierSchema).nullable(),
        }),
      ),
    }),
  ),
  follow_from: z.number().describe("From this score on, the listing links to the tool without nofollow."),
  active: z.strictObject({ full_days: z.number().int(), half_days: z.number().int() }),
  active_actions: z.array(z.string()),
  order_rules: z.array(z.string()),
  review_ask: z.string(),
  changes: z.array(z.strictObject({ version: z.string(), date: z.string(), text: z.string() })),
  url: z.string(),
});

const submissionInput = z.strictObject({
  url: z
    .string()
    .trim()
    .min(8)
    .max(300)
    .regex(/^https?:\/\//i, "Give the full address, starting with https://.")
    .describe("Address of the tool's own website, e.g. https://example.com."),
});

const submissionOutput = z.strictObject({
  url: z.string(),
  site: z.string().describe("The website as Tulimoa compares it: host without www."),
  listed: z.boolean().describe("A live listing already uses this website. Submissions still in review are not visible here."),
  listing: z.strictObject({ slug: z.string(), name: z.string(), tulimoa_url: z.string() }).nullable(),
  submit_url: z.string().describe("The submission form with the address filled in."),
  sign_in: z.string(),
  rules: z.strictObject({ listed: z.array(z.string()), not_listed: z.array(z.string()) }),
  what_you_need: z.array(z.string()),
  review_time: z.string(),
  docs_url: z.string(),
  rules_url: z.string(),
  terms_url: z.string(),
});

const SIGN_IN =
  "Without sign-in, open submit_url in a browser and finish the form there. An agent signed in to Tulimoa (scope listings:write) " +
  "can call submit_listing directly. Before the first submission the account must accept the current Terms on tulimoa.com. " +
  "Payment never happens over MCP.";

const WHAT_YOU_NEED = [
  "Your own product with its own website, live and usable now. At most 2 listings per account.",
  "Proof that the tool is yours: an account email address on the tool's domain, or a link Tulimoa sends to an address on that domain.",
  "A short line of 20 to 90 characters and a description of 250 to 600 characters.",
  "A logo (PNG, JPEG or WebP). Tulimoa takes it from your site if it finds one.",
  `Your promise: what a new user has after 1 to ${PROMISE_MAX_MINUTES} minutes, as a result of 10 to 120 characters.`,
  "The test: how Tulimoa can try the promise (over MCP, over an API or in a browser) and the address where a new user starts.",
  "Optional: the address of your release notes, a changelog page or feed.",
  "Yes or no: a full review by Tulimoa. It is free and does not change the score.",
  `Speed: free and ${REVIEW_TIME}, not fixed, or the ${OFFERS.launch.name} for ${usd(OFFERS.launch.price)} on tulimoa.com (48 hours, for businesses).`,
];

export function registerAboutTools(server: McpServer, env: Env, ctx: ExecutionContext): void {
  server.registerTool(
    "list_categories",
    {
      title: "List categories",
      description:
        "The categories of the Tulimoa directory with their id, a short intro, how many live listings each has and the " +
        "category page. Call it to get a valid category id for search_listings or top_listings.",
      inputSchema: z.strictObject({}),
      outputSchema: categoriesOutput,
      annotations: READ_ANNOTATIONS,
      _meta: READ_META,
    },
    async () =>
      withCatalog(env, ctx, "list_categories", (c) => {
        const categories = categoriesOf(c);
        const structured = { categories, total_listings: c.listings.length };
        const text = [
          `${c.listings.length} live listings in ${categories.filter((x) => x.count > 0).length} categories:`,
          ...categories.filter((x) => x.count > 0).map((x) => `${x.id}: ${x.label} (${x.count})`),
        ].join("\n");
        return ok(structured, text, [{ uri: `${SITE}/directory`, name: "directory", title: "Tulimoa directory" }]);
      }),
  );

  server.registerTool(
    "get_method",
    {
      title: "How the score works",
      description:
        "The Tulimoa score model: six blocks and every row with its points and what it checks, what counts as being " +
        "active, how lists are ordered and what money cannot buy. Call it before explaining a score to a user.",
      inputSchema: z.strictObject({}),
      outputSchema: methodOutput,
      annotations: READ_ANNOTATIONS,
      _meta: READ_META,
    },
    async () => {
      const m = methodOut();
      const text = [
        `Tulimoa score ${m.version}, 0 to ${m.max}: ${m.blocks.map((b) => `${b.label} ${b.max.toFixed(1)}`).join(", ")}.`,
        "Pending points are not checked yet; they are not failed. Money never changes the score or the order.",
        m.url,
      ].join("\n");
      return ok(m, text, [{ uri: m.url, name: "method", title: "How Tulimoa scores" }]);
    },
  );

  server.registerTool(
    "start_submission",
    {
      title: "Start a submission",
      description:
        "Check whether a website is already listed on Tulimoa and get everything needed to submit it: the submission " +
        "form link with the address filled in, the listing rules and what the form asks for. It submits nothing. " +
        "A signed-in agent can submit with submit_listing instead.",
      inputSchema: submissionInput,
      outputSchema: submissionOutput,
      annotations: READ_ANNOTATIONS,
      _meta: READ_META,
    },
    async (args) => {
      const url = (args as z.infer<typeof submissionInput>).url;
      const site = siteKey(url);
      if (!site) return fail("invalid_input", "Give the full address of the tool's own website, e.g. https://example.com.");
      // Ob schon gelistet: nur live Listings, gleicher Host (Regel private.site_key). Ohne Stand gilt: unbekannt, also nein.
      let listing: { slug: string; name: string; tulimoa_url: string } | null = null;
      try {
        const c = await getCatalog(env, ctx);
        const hit = c.listings.find((l) => siteKey(l.url) === site);
        if (hit) {
          const s = summaryOf(hit);
          listing = { slug: s.slug, name: s.name, tulimoa_url: s.tulimoa_url };
        }
      } catch {
        listing = null;
      }
      const submitUrl = `${SITE}/submit?url=${encodeURIComponent(url)}`;
      const structured = {
        url,
        site,
        listed: !!listing,
        listing,
        submit_url: submitUrl,
        sign_in: SIGN_IN,
        rules: { listed: [...LISTED], not_listed: [...NOT_LISTED] },
        what_you_need: WHAT_YOU_NEED,
        review_time: REVIEW_TIME_LONG,
        docs_url: `${SITE}/docs/submit`,
        rules_url: `${SITE}/method#listing-rules`,
        terms_url: `${SITE}/terms`,
      };
      const text = listing
        ? `${site} is already listed as ${listing.name}: ${listing.tulimoa_url}. The owner changes it in the dashboard.`
        : [
            `${site} has no live listing on Tulimoa. Submit it here: ${submitUrl}`,
            "A signed-in agent can call submit_listing instead. Submissions in review are not visible here.",
            `Free submissions are checked ${REVIEW_TIME}.`,
          ].join("\n");
      const links = listing
        ? [{ uri: listing.tulimoa_url, name: listing.slug, title: listing.name }]
        : [{ uri: submitUrl, name: "submit", title: "Submit to Tulimoa" }];
      return ok(structured, text, links);
    },
  );
}

/** Ressourcen für Clients, die Ressourcen lesen: die Methode als Markdown und die Kategorien als JSON. */
export function registerReadResources(server: McpServer, env: Env, ctx: ExecutionContext): void {
  server.registerResource(
    "method",
    "tulimoa://method",
    { title: "How the Tulimoa score works", description: "The score model V1, the active rule and the order rule.", mimeType: "text/markdown" },
    async (uri) => ({ contents: [{ uri: uri.href, mimeType: "text/markdown", text: methodMarkdown() }] }),
  );
  server.registerResource(
    "categories",
    "tulimoa://categories",
    { title: "Tulimoa categories", description: "Category ids, intros and live listing counts.", mimeType: "application/json" },
    async (uri) => {
      try {
        const c = await getCatalog(env, ctx);
        return { contents: [{ uri: uri.href, mimeType: "application/json", text: JSON.stringify({ categories: categoriesOf(c), total_listings: c.listings.length }) }] };
      } catch {
        return { contents: [{ uri: uri.href, mimeType: "text/plain", text: "busy: The Tulimoa directory could not be loaded right now. Try again in a minute." }] };
      }
    },
  );
}
