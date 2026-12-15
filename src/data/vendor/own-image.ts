// Kopie aus tulimoa-astro-party/src/lib/own-image.ts (Commit 27d0cae), Stand 2026-12-15.
// Hier nicht von Hand ändern: dort ändern und neu kopieren. scripts/check-vendor.mjs vergleicht beide Fassungen.
// Unverändert bis auf diesen Kopf.

// Bilder aus den Daten (Logos, Profilbilder) zeigen wir nur aus dem eigenen Speicher (Befund G307, 2026-11-29).
// Ein Logo auf der Seite des Tools hieße: Jeder Besucher schickt seine IP-Adresse dorthin. Alles andere zeigt
// die Kachel mit den Anfangsbuchstaben. Neue Logos legt das Einreichen ohnehin in den Speicher (lib/check/logo.ts).
// Ohne Abhängigkeiten, damit es im Bau, im Worker und in node --test gleich läuft.

/** Öffentlicher Speicher des Supabase-Projekts, wie SUPABASE_URL in astro.config.mjs. Ändert sich die Adresse, auch hier. */
const STORAGE = { origin: 'https://hqwubccvjdekjqsgozfa.supabase.co', path: '/storage/v1/object/public/' };
/** Die eigene Seite, wie SITE.url in lib/site.ts. */
const SELF = 'https://tulimoa.com';

/** Die Adresse, wenn das Bild aus dem eigenen Speicher, von tulimoa.com oder als data:-Bild kommt. Sonst null. */
export function ownImage(url: string | null | undefined): string | null {
  if (!url) return null;
  // data:-Bilder laden nichts nach (Logo der Vorschau im Dashboard, eingebettete Logos im Badge).
  if (url.startsWith('data:image/')) return url;
  // Eigene Pfade, aber keine, die der Browser auf eine fremde Seite auflöst: //host, /\host oder /<Tab>/host (Tab und
  // Zeilenumbruch streicht der Browser). Darum lösen wir den Pfad so auf wie er und prüfen, wo er landet.
  if (url.startsWith('/')) {
    try { return new URL(url, SELF).origin === SELF ? url : null; } catch { return null; }
  }
  let u: URL;
  try { u = new URL(url); } catch { return null; }
  if (u.username || u.password) return null;
  if (u.origin === STORAGE.origin && u.pathname.startsWith(STORAGE.path)) return url;
  if (u.origin === SELF) return url;
  return null;
}
