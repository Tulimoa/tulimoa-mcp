// Teilkopie aus tulimoa-astro-party/src/pages/method.astro (Commit 27d0cae), Stand 2026-12-15: die ersten drei Punkte des
// Abschnitts „How we sort“ (id="order") als reiner Text ohne <strong>. Die übrigen drei (Werbeplatz, Kasten oben, eigene
// Sortierung) betreffen nur die Website. scripts/check-vendor.mjs prüft, dass jeder Satz dort noch so steht.

export const ORDER_RULES = [
  'Highest score first. The directory, the category pages and the search results are sorted by score, the way it is shown with one decimal. Tools without a score yet come last.',
  'Same score, random order. Tools with the same score appear in a random order. It is drawn anew every day when the site is rebuilt, so no tool keeps a place by its name or its date.',
  'Nothing else decides the order. No payment and no badge moves a tool up.',
] as const;
