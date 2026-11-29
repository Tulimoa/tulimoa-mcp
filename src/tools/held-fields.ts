// Felder eines live Listings, die erst nach der Freigabe gelten (Florian 2026-11-29, Terms 5.5 und 5.7).
// Quelle ist private.listing_change_fields() in tulimoa-astro/supabase/sql/aenderungen_pruefen_2026_11_29.sql.
// Gleiche Liste in Tulimoa-admin src/lib/listings/held-fields.ts. Läuft eine Liste auseinander, fällt es auf: Die
// Funktion listing_change_propose_for lehnt unbekannte Felder ab.

export const HELD_FIELDS = [
  // Name und Texte
  "name", "url", "short_description", "tagline", "long_description", "content_blocks", "features", "use_cases",
  "integrations", "ideal_for", "not_for",
  // Einordnung und Preis
  "category", "country", "tags", "pricing_model", "pricing_detail",
  // Bilder
  "logo_url", "hero_url", "gallery_urls", "gallery_captions",
  // Firma und Links
  "founded_year", "team_size", "docs_url", "demo_url", "notable_customers", "open_source", "funding_stage", "changelog_url",
  // MCP
  "mcp", "mcp_server_url", "mcp_docs_url", "mcp_auth",
  // Daten und KI
  "agent_interfaces", "data_region", "eu_hosted", "gdpr_dpa", "hosting_provider", "ai_usage", "model_source",
  "trains_on_customer_data", "certifications",
  // Versprechen und Test
  "promise_minutes", "promise_text", "test_way", "test_start_url", "test_task", "test_sample_input",
] as const;

const HELD = new Set<string>(HELD_FIELDS);

/** Teilt eine Änderung: held wartet auf die Freigabe (listing_changes), direct gilt sofort (Badge, X-Angaben). */
export function splitHeld(patch: Record<string, unknown>): { held: Record<string, unknown>; direct: Record<string, unknown> } {
  const held: Record<string, unknown> = {};
  const direct: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(patch)) {
    if (v === undefined) continue;
    (HELD.has(k) ? held : direct)[k] = v;
  }
  return { held, direct };
}

/** Der Satz, den der Gründer nach dem Speichern eines live Listings überall liest (Editor, MCP, Dashboard). */
export const HELD_NOTICE = "Your changes are waiting for a check. Your listing shows the last checked version until then.";
