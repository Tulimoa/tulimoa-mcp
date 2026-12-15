// Öffentliche Schnittstelle der Datenschicht des MCP-Servers. Die Lese-Tools (src/tools/read) und die Schreib-Tools
// (Kern) holen alles von hier. Lesen nur mit dem Anon-Schlüssel, ein Stand gilt 300 Sekunden (snapshot.ts).
import { getCatalog, type Catalog } from './snapshot';
import { summaryOf, type ListingSummary } from './views';
import type { ReadEnv } from './rest';

export { getCatalog, resetCatalogMemo, SNAPSHOT_TTL_SECONDS } from './snapshot';
export type { Catalog, ReviewItem, RawData } from './snapshot';
export type { ReadEnv } from './rest';
export { summaryOf, tulimoaUrl, categoryUrl, SITE, METHOD_URL } from './views';
export type { ListingSummary, ScoreSummary, PromiseSummary } from './views';
export { LISTED, NOT_LISTED } from './vendor/rules';
export { REVIEW_TIME, REVIEW_TIME_LONG, REVIEW_DAYS } from './vendor/checks';
export { siteKey } from './vendor/site-key';
export type { PublicListing } from './vendor/listing';

/** Gleiche Regel wie SLUG in der API der Seite: klein, Ziffern und Bindestrich, höchstens 80 Zeichen. */
export const SLUG_RE = /^[a-z0-9][a-z0-9-]{0,79}$/;

/**
 * Die öffentliche Kurzfassung eines live Listings (wie eine Zeile von search_listings), sonst null. Für die Antworten
 * der Schreib-Tools. Wirft nie: Fehlt das Listing (noch nicht live, etwa gerade eingereicht und in der Prüfung) oder
 * lässt sich der Stand gerade nicht laden, kommt null. Der Stand kann bis zu 300 Sekunden alt sein.
 */
export async function getListingBySlug(env: ReadEnv, ctx: Pick<ExecutionContext, 'waitUntil'> | null, slug: string): Promise<ListingSummary | null> {
  if (typeof slug !== 'string' || !SLUG_RE.test(slug)) return null;
  try {
    const c: Catalog = await getCatalog(env, ctx);
    const l = c.bySlug.get(slug);
    return l ? summaryOf(l) : null;
  } catch {
    return null;
  }
}

