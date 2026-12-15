// Teilkopie aus tulimoa-astro-party/src/lib/seo.ts (Commit 27d0cae), Stand 2026-12-15: MIN_PART, BREAK, DANGLING, tidy, cutAt
// und cut (für taglineFrom in listing.ts), unverändert. Hier nicht von Hand ändern. scripts/check-vendor.mjs vergleicht.

/** Unter so vielen Zeichen ist ein gekürzter Satz kein Satz mehr („iPhone app“ hat 10). */
const MIN_PART = 8;

// Stellen, an denen ein Satz sinnvoll enden darf: Satzende, Satzzeichen, Strich mit Leerzeichen, Präposition.
// Der Fund steht immer vor dem Zeichen bzw. Wort, abgeschnitten wird davor. Komma und Doppelpunkt nur mit Leerzeichen
// (oder dem Ende) danach: In „100,000+“ oder „12:30“ ist keine Grenze (Prüfung 2026-12-03: Sim stand sonst als „used by 100“ da).
const BREAK = /[.!?](?=\s)|\s(?:and|or|with|for|that|which|who|where|when|to|from|in|of|on|onto|into|at|as|by|via|without|within|across|through|over|after|before|about|between|like|than|per|so|while|plus|using|including|combining|helping|letting|giving|then|but)\s|\s?(?:[;(—–|]|[:,](?!\S))\s?|\s[-+]\s/gi;
// Wörter, mit denen ein gekürzter Satz nicht enden soll.
const DANGLING = /\s+(?:and|or|with|for|that|which|who|whose|what|how|where|when|to|from|in|of|on|onto|into|at|as|by|via|without|within|across|through|over|after|before|about|between|like|than|per|so|while|plus|then|but|the|a|an|your|our|its|their|his|her|any|every|each|all|more|most|is|are|can|will|be|built|designed|made|powered|based|focused|aimed|used)$/i;

/** Satzzeichen, Füllwörter und offene Klammern am Ende weg, bis nichts mehr hängt. */
function tidy(s: string): string {
  let t = s.trim();
  for (let i = 0; i < 6; i++) {
    const before = t;
    // „… platform for building“: ein Zweck ohne Gegenstand fällt mit weg.
    t = t.replace(/[\s,;:(\-—–|/&+·]+$/u, '').replace(DANGLING, '').replace(/\s+(?:for|of|to)\s+\p{L}+ing$/iu, '').trim();
    // Eine offene Klammer ohne Gegenstück: davor abschneiden.
    if ((t.match(/\(/g) ?? []).length > (t.match(/\)/g) ?? []).length) t = t.slice(0, t.lastIndexOf('(')).trim();
    if (t === before) break;
  }
  // Anführungszeichen ohne Gegenstück fallen weg.
  if ((t.match(/"/g) ?? []).length % 2) t = t.replace(/"/g, '');
  if ((t.match(/“/g) ?? []).length !== (t.match(/”/g) ?? []).length) t = t.replace(/[“”]/g, '');
  return t;
}

/**
 * Kürzt auf höchstens `max` Zeichen: an der letzten Satz- oder Satzteilgrenze, die mindestens MIN_PART Zeichen
 * stehen lässt, sonst nach dem letzten ganzen Wort. Nie mitten im Wort. Leer, wenn kein ganzes Wort passt.
 */
export const cutAt = (text: string, max: number): string => cut(text, max).text;

type Cut = { text: string; at: 'none' | 'break' | 'word'; mark?: string };

/** Wie cutAt, sagt dazu, wo geschnitten wurde: gar nicht, an einer Grenze (mit Zeichen) oder nach einem Wort. */
function cut(text: string, max: number): Cut {
  const t = text.trim();
  if (t.length <= max) return { text: t, at: 'none' };
  let hit: RegExpMatchArray | null = null;
  for (const m of t.matchAll(BREAK)) if (m.index! <= max && m.index! >= MIN_PART) hit = m;
  if (hit) return { text: tidy(t.slice(0, hit.index)), at: 'break', mark: hit[0].trim() };
  const head = t.slice(0, max + 1);
  if (!/\s/.test(head.trim())) return { text: '', at: 'word' };
  return { text: tidy(head.replace(/\s+\S*$/, '')), at: 'word' };
}
