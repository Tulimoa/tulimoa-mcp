// Teilkopie aus tulimoa-astro-party/src/lib/rules.ts (Commit 27d0cae), Stand 2026-12-15: LISTED und NOT_LISTED, unverändert.
// Hier nicht von Hand ändern: dort ändern und neu kopieren. scripts/check-vendor.mjs vergleicht beide Fassungen.

// Was Tulimoa listet und was nicht. Eine Quelle für Submit (Schritt Regeln) und /method#listing-rules.
// Florian 2026-11-10: keine Apps, eine eigene Website ist Pflicht. Anders als die alten Richtlinien
// reicht eine Seite im Code-Verzeichnis allein nicht mehr.
export const LISTED = [
  'AI tools, and tools agents can use over MCP, an API or a CLI',
  'Products with their own website, live and usable now',
  'Your own product, at most 2 per account',
] as const;

export const NOT_LISTED = [
  'Apps only in an app store',
  'A marketplace page, link-in-bio or profile as the only website',
  'Waitlists, placeholders, a sales call before the first result',
  // Gemeint ist die Website einer Agentur als Produkt. Agenturen, die für Kunden listen: /for-agencies (Florian 2026-11-27).
  'Agency websites, list pages, gambling, adult content',
] as const;
