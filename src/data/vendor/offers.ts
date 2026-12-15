// Teilkopie aus tulimoa-astro-party/src/lib/offers.ts (Commit 27d0cae), Stand 2026-12-15: nur der Eintrag launch aus OFFERS
// und usd. Über MCP gibt es keine Kasse, start_submission nennt das Paket nur. scripts/check-vendor.mjs vergleicht.

export const OFFERS = {
  launch: { name: 'Launch package', price: 5, unit: 'once' },
} as const;

export const usd = (n: number) => (n === 0 ? '$0' : '$' + String(n));
