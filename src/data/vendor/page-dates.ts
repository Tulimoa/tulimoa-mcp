// Teilkopie aus tulimoa-astro-party/src/lib/page-dates.ts (Commit 27d0cae), Stand 2026-12-15: DAY, timeOf, newest und newestOf,
// unverändert. Hier nicht von Hand ändern: dort ändern und neu kopieren. scripts/check-vendor.mjs vergleicht beide Fassungen.

const DAY = /^\d{4}-\d{2}-\d{2}$/;

const timeOf = (v: string): number => (DAY.test(v) ? Date.parse(`${v}T00:00:00Z`) : Date.parse(v));

/**
 * Das Jüngste der Angaben, als Tag („2026-11-30“) oder Zeitpunkt („2026-11-30T10:00:00.123+00:00“). Leere und
 * ungültige zählen nicht. Bei gleichem Zeitpunkt gewinnt der Zeitpunkt vor dem bloßen Tag.
 */
export const newest = (...vals: (string | null | undefined)[]): string | undefined => newestOf(vals);

/** Wie newest, für lange Listen (alle Listings): ohne Spread in den Aufruf. */
export function newestOf(vals: Iterable<string | null | undefined>): string | undefined {
  let best: string | undefined;
  let bestAt = -Infinity;
  for (const v of vals) {
    if (typeof v !== 'string' || !v.trim()) continue;
    const at = timeOf(v.trim());
    if (Number.isNaN(at)) continue;
    if (at > bestAt || (at === bestAt && best !== undefined && DAY.test(best) && !DAY.test(v.trim()))) {
      best = v.trim();
      bestAt = at;
    }
  }
  return best;
}
