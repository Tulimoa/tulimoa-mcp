// Reihenfolge nach Score wie im Verzeichnis (Florian 2026-11-29): Score, wie er angezeigt wird (eine
// Nachkommastelle), höchster zuerst. Bei gleichem Score ein Zufall aus Slug und Tag in UTC, der jeden Tag neu gezogen
// wird. Ohne gespeicherten Score steht ein Listing hinter allen mit Score. Sonst zählt nichts, kein Badge, keine
// Aufrufe, kein Datum.
// Kopie von tulimoa-astro/src/lib/score/order.ts (dort mit Test, scripts/test-order.mjs). Wer die Rechnung dort
// ändert, ändert sie hier mit, sonst ordnen Seite und MCP-Server Gleichstände verschieden.

/** Tag in UTC, etwa 2026-11-29. Der Samen für die Reihenfolge bei gleichem Score. */
export const utcDay = (d: Date = new Date()): string => d.toISOString().slice(0, 10);

/** Der Score in Zehnteln, so wie er angezeigt wird. Ohne Score -1, also hinter jedem Listing mit Score. */
export const shownTenths = (score: number | null | undefined): number =>
  typeof score === "number" && Number.isFinite(score) ? Math.round(Number(score.toFixed(1)) * 10) : -1;

/** Fester Zufallsschlüssel je Slug und Samen: FNV-1a über 32 Bit, danach der Schluss von Murmur3. */
export function tieKey(slug: string, seed: string): number {
  const s = `${seed}|${slug}`;
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  h ^= h >>> 16;
  h = Math.imul(h, 0x85ebca6b);
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35);
  h ^= h >>> 16;
  return h >>> 0;
}

/** Vergleich für sort: höchster angezeigter Score zuerst, bei Gleichstand der Zufallsschlüssel, ganz zuletzt der Slug. */
export function byShownScore<T>(
  score: (x: T) => number | null | undefined,
  slug: (x: T) => string,
  seed: string,
): (a: T, b: T) => number {
  return (a, b) => {
    const d = shownTenths(score(b)) - shownTenths(score(a));
    if (d) return d;
    const sa = slug(a);
    const sb = slug(b);
    return tieKey(sa, seed) - tieKey(sb, seed) || (sa < sb ? -1 : sa > sb ? 1 : 0);
  };
}
