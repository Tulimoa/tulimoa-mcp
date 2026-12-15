// Teilkopie aus tulimoa-astro-party/src/lib/checks.ts (Commit 27d0cae), Stand 2026-12-15: REVIEW_DAYS, REVIEW_TIME und
// REVIEW_TIME_LONG, unverändert. Hier nicht von Hand ändern: dort ändern und neu kopieren. scripts/check-vendor.mjs vergleicht.

/** Prüfzeit ohne Launch-Paket in Tagen, ab der Einreichung. Ein Ziel, keine Frist (Florian 2026-12-14: 30 statt 14 Tage,
 *  „usually within 30 days“, nicht fest). Dieselbe Zahl rechnen private.listing_review_due
 *  (supabase/sql/pruefzeit_30_tage_2026_12_14.sql) und REVIEW_DAYS im Admin (src/lib/listings/review-due.ts). Die Terms
 *  (data/legal/terms.html 5.5 und 9) sind fester Text: Bei einer neuen Zahl dort von Hand mitziehen
 *  (scripts/test-copy-cadence.mjs prüft das). Das Launch-Paket bleibt bei 48 Stunden. */
export const REVIEW_DAYS = 30;
/** Kurz, klein geschrieben, für Listen, Fakten und Sätze: „usually within 30 days“. */
export const REVIEW_TIME = `usually within ${REVIEW_DAYS} days`;
/** Lang, zwei ganze Sätze für Hilfe und Docs (Wortlaut Florian 2026-12-14). */
export const REVIEW_TIME_LONG = `We usually decide within ${REVIEW_DAYS} days. It can take longer, and the time is not fixed.`;
