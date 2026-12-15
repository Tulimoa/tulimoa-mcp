// Kopie aus tulimoa-astro-party/src/lib/score/order.ts (Commit 27d0cae), Stand 2026-12-15.
// Hier nicht von Hand ändern: dort ändern und neu kopieren. scripts/check-vendor.mjs vergleicht beide Fassungen.
// Unverändert bis auf diesen Kopf.

// Reihenfolge nach Wert (Florian 2026-11-29): „Wir sortieren nach Score und alle 24h wird die Seite neu gebaut und
// alle mit dem gleichen Score kriegen eine zufällige Position innerhalb des Scores.“
//
// Verglichen wird der Wert, wie er auf der Seite steht (eine Nachkommastelle), damit keine verborgene Stelle
// entscheidet. Bei gleichem Wert entscheidet ein Schlüssel aus Slug und Samen. Der Samen ist der Tag des Baus in UTC:
// Ein Bau ordnet auf jeder Seite gleich, der erste Bau eines neuen Tages zieht neu. Sonst zählt nichts, kein Name,
// kein Datum, keine Reviews, keine Zahlung, kein Badge. Erklärt auf /method#order und /docs/score#order.
// Dieselbe Rechnung steht im MCP-Server (tulimoa-mcp, src/order.ts): Wer sie hier ändert, ändert sie dort mit.
// Ohne Abhängigkeiten, damit Node die Datei im Test direkt liest (scripts/test-order.mjs).

/** Tag in UTC, etwa 2026-11-29. Der Samen für die Reihenfolge bei gleichem Wert. */
export const utcDay = (d: Date = new Date()): string => d.toISOString().slice(0, 10);

/** Der Wert in Zehnteln, so wie er angezeigt wird (f1 in lib/format.ts). Ohne Wert steht ein Listing hinter allen mit Wert. */
export const shownTenths = (score: number | null | undefined): number =>
  typeof score === 'number' && Number.isFinite(score) ? Math.round(Number(score.toFixed(1)) * 10) : -1;

/**
 * Fester Zufallsschlüssel je Slug und Samen: FNV-1a über 32 Bit, danach der Schluss von Murmur3, damit ein anderer
 * Tag die Schlüssel ganz neu mischt. Gleich in Node, workerd und im Browser.
 */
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

/**
 * Vergleich für sort: höchster angezeigter Wert zuerst, bei gleichem Wert der Zufallsschlüssel. Nur wenn auch der
 * gleich ist (sehr selten), der Slug, damit die Reihenfolge immer feststeht.
 */
export function byShownScore<T>(score: (x: T) => number | null | undefined, slug: (x: T) => string, seed: string): (a: T, b: T) => number {
  return (a, b) => {
    const d = shownTenths(score(b)) - shownTenths(score(a));
    if (d) return d;
    const sa = slug(a);
    const sb = slug(b);
    return tieKey(sa, seed) - tieKey(sb, seed) || (sa < sb ? -1 : sa > sb ? 1 : 0);
  };
}
