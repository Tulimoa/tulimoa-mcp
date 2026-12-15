// Kopie aus tulimoa-astro-party/src/lib/every-row.ts (Commit 27d0cae), Stand 2026-12-15.
// Hier nicht von Hand ändern: dort ändern und neu kopieren. scripts/check-vendor.mjs vergleicht beide Fassungen.
// Unverändert bis auf diesen Kopf.

// Alle Zeilen einer Supabase-Abfrage, Seite für Seite. Supabase gibt je Abfrage höchstens 1000 Zeilen zurück
// (max_rows) und schneidet still ab. Am 2026-12-05 fehlten so Prüfzeilen, Listings standen auf 0, und acht Gründer
// bekamen „von 0,8 auf 0“ (live-score.ts, mail/watch.ts). Jede Abfrage über viele Listings geht darum hierüber:
// mit fester Reihenfolge (order, zuletzt eine eindeutige Spalte) und Gesamtzahl (select mit { count: 'exact' }).
// Fehlt am Ende eine Zeile, bricht sie ab, statt mit zu wenig Zeilen weiterzurechnen.
// Ohne Importe, damit sie in Astro und in den Node-Tests (scripts/test-*.mjs) gleich läuft.

/** So viele Zeilen gibt Supabase je Abfrage höchstens zurück. */
export const PAGE = 1000;
type Page<R> = { data: R[] | null; error: { message: string } | null; count: number | null };

export async function every<R = Record<string, any>>(page: (from: number, to: number) => PromiseLike<Page<R>>, what: string): Promise<R[]> {
  const out: R[] = [];
  for (;;) {
    const r = await page(out.length, out.length + PAGE - 1);
    if (r.error) throw new Error(`${what}: ${r.error.message}`);
    if (typeof r.count !== 'number') throw new Error(`${what}: no row count`);
    const rows = r.data ?? [];
    out.push(...rows);
    if (out.length >= r.count) return out;
    if (rows.length === 0) throw new Error(`${what}: only ${out.length} of ${r.count} rows`);
  }
}
