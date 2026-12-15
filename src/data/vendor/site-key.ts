// Teilkopie aus tulimoa-astro-party/src/lib/mail/loaders.ts (Commit 27d0cae), Stand 2026-12-15: siteKey, unverändert. Gleiche
// Regel wie private.site_key in der Datenbank (supabase/sql/submit_backend_2026_11_24.sql). scripts/check-vendor.mjs vergleicht.

/** Wie private.site_key in der Datenbank: Host ohne www, klein, ohne Punkt am Ende, nur DNS-Zeichen, sonst null.
 *  Der Auslöser mail_submit_unfinished vergleicht damit Scan und Listing, der Lader muss dasselbe sehen. */
export function siteKey(url: string | null | undefined): string | null {
  const m = /^https?:\/\/(?:[^/?#@]*@)?(?:www\.)?([a-z0-9.-]+)(?::[0-9]+)?(?:[/?#]|$)/i.exec(String(url ?? '').trim());
  const k = m ? m[1]!.toLowerCase().replace(/\.+$/, '') : '';
  return /^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(k) ? k : null;
}
