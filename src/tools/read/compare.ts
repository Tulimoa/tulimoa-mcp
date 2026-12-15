// T6 compare_listings: zwei oder drei Listings nebeneinander, mit einer Tabelle zum Vorlesen. Bewusst ohne Gewinner.
import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/server";
import type { Env } from "../../types";
import { compareOf } from "../../data/views";
import type { PublicListing } from "../../data/vendor/listing";
import { READ_ANNOTATIONS, READ_META, fail, notFound, ok, promiseStateSchema, slugSchema, withCatalog } from "./common";

const NOTE = "Pending points are not failed. Money never changes the score.";

const nullableStr = z.string().nullable();
const blockGot = z.strictObject({ wow: z.number(), in: z.number(), agent: z.number(), trust: z.number(), active: z.number(), reviews: z.number() });

const compareInput = z.strictObject({
  slugs: z.array(slugSchema).min(2).max(3).describe("Two or three different listing slugs."),
});

const compareOutput = z.strictObject({
  items: z.array(
    z.strictObject({
      slug: z.string(),
      name: z.string(),
      tulimoa_url: z.string(),
      score: z.strictObject({ total: z.number().nullable(), pending: z.number().nullable(), shown: z.string(), blocks: blockGot.nullable() }),
      promise: z.strictObject({ state: promiseStateSchema, minutes: z.number().nullable(), measured_seconds: z.number().nullable() }),
      pricing: z.strictObject({ model: nullableStr, label: z.string() }),
      agent_label: nullableStr,
      data: nullableStr,
      hq: nullableStr,
      accepted_reviews: z.number().int(),
      checked_at: nullableStr,
      activity_days: z.number().int().nullable(),
    }),
  ),
  rows: z.array(z.strictObject({ label: z.string(), values: z.array(z.string()) })).describe("A table, one value per item in the same order."),
  note: z.string(),
});

export function registerCompareTool(server: McpServer, env: Env, ctx: ExecutionContext): void {
  server.registerTool(
    "compare_listings",
    {
      title: "Compare listings",
      description:
        "Put two or three Tulimoa listings side by side: score and its six blocks, the founder's promise and the measured " +
        "time, pricing, agent access, where data is kept, company country, accepted reviews and when the founder was last " +
        "active. rows is a ready table. There is no winner field: explain the differences and let the user decide.",
      inputSchema: compareInput,
      outputSchema: compareOutput,
      annotations: READ_ANNOTATIONS,
      _meta: READ_META,
    },
    async (args) =>
      withCatalog(env, ctx, "compare_listings", (c) => {
        const slugs = (args as z.infer<typeof compareInput>).slugs;
        if (new Set(slugs).size !== slugs.length) return fail("invalid_input", "Give two or three different slugs.");
        const items: PublicListing[] = [];
        for (const s of slugs) {
          const l = c.bySlug.get(s);
          if (!l) return notFound(s);
          items.push(l);
        }
        const { items: out, rows } = compareOf(items);
        const structured = { items: out, rows, note: NOTE };
        const text = [
          ...rows.slice(0, 2).concat(rows.filter((r) => ["Promise", "Pricing", "Agent access"].includes(r.label))).map(
            (r) => `${r.label}: ${r.values.map((v, i) => `${out[i].name} ${v}`).join(" | ")}`,
          ),
          NOTE,
          ...out.map((i) => i.tulimoa_url),
        ].join("\n");
        return ok(structured, text, out.map((i) => ({ uri: i.tulimoa_url, name: i.slug, title: i.name })));
      }),
  );
}
