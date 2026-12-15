// Logo fuer submit_listing und edit_listing. Der Agent nennt eine https-Adresse (kein Base64, spart Tokens); der Worker
// holt das Bild einmal und legt es genau dort ab, wo die Website es ablegt (tulimoa-astro/src/lib/check/logo.ts,
// storeLogo): Speicher `logos`, Ordner des Kontos, Datei {Zeit}-{Zufall}.{png|jpg|webp}, unveraendert, mit
// cacheControl "31536000, immutable". submit_listing nimmt als logo_url nur eine Adresse in diesem Ordner an.
//
// Regeln beim Holen, wie fetchLogo und safeUrl der Website:
//   - nur https, ohne Benutzer, Passwort und Port, ein echter DNS-Name (keine IP, keine internen Endungen);
//   - Umleitungen von Hand (redirect: manual), hoechstens 3, jedes Ziel wird neu geprueft; dazu
//     global_fetch_strictly_public in wrangler.jsonc gegen private Adressen;
//   - hoechstens 2 MB (LOGO_MAX_BYTES), 8 Sekunden je Abruf, Kennung TulimoaCheck;
//   - die ersten Bytes entscheiden: nur PNG, JPEG oder WebP (imageKind), ein PNG unter 64 px Kante ist ein Favicon.
// robots.txt prueft dieser Weg nicht: Die Adresse kommt vom Konto selbst, wie ein Upload im Formular.
// Liegt die Adresse schon im Ordner des Kontos (isOwnLogo), wird nichts geholt.

import type { SupabaseClient } from "@supabase/supabase-js";
import type { Env } from "../../types";

export const LOGO_MAX_BYTES = 2_097_152;
const MIN_SIDE = 64;
const FETCH_MS = 8000;
const MAX_HOPS = 3;
const UA = "TulimoaCheck/1.0 (+https://tulimoa.com)";

const PRIVATE_TLD = /\.(?:local|localhost|internal|test|invalid|example|lan|home|corp|intranet|localdomain|arpa|onion)$/;
const DNS_NAME = /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z][a-z0-9-]{0,61}[a-z0-9]$/;

type Kind = { mime: "image/png" | "image/jpeg" | "image/webp"; ext: "png" | "jpg" | "webp" };

export type LogoResult = { ok: true; url: string; path: string | null } | { ok: false; error: string };

/** Wie safeUrl der Website: nur oeffentliche https-Adressen. */
function safeUrl(raw: string): URL | null {
  const text = String(raw ?? "").trim();
  if (!text || text.length > 2000) return null;
  let u: URL;
  try {
    u = new URL(text);
  } catch {
    return null;
  }
  if (u.protocol !== "https:" || u.username || u.password || u.port) return null;
  const host = u.hostname.toLowerCase();
  if (host.length > 253 || !DNS_NAME.test(host) || PRIVATE_TLD.test(host)) return null;
  u.hash = "";
  return u;
}

function imageKind(b: Uint8Array): Kind | null {
  if (b.length >= 24 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47 && b[4] === 0x0d && b[5] === 0x0a && b[6] === 0x1a && b[7] === 0x0a) {
    return { mime: "image/png", ext: "png" };
  }
  if (b.length >= 4 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return { mime: "image/jpeg", ext: "jpg" };
  if (b.length >= 16 && b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46 && b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50) {
    return { mime: "image/webp", ext: "webp" };
  }
  return null;
}

function pngSize(b: Uint8Array): { w: number; h: number } {
  const n = (i: number) => ((b[i]! << 24) | (b[i + 1]! << 16) | (b[i + 2]! << 8) | b[i + 3]!) >>> 0;
  return { w: n(16), h: n(20) };
}

async function readCapped(res: Response, max: number): Promise<Uint8Array | null> {
  if (!res.body) return null;
  const reader = res.body.getReader();
  const parts: Uint8Array[] = [];
  let size = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > max) {
        await reader.cancel().catch(() => undefined);
        return null;
      }
      parts.push(value);
    }
  } catch {
    return null;
  }
  const out = new Uint8Array(size);
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.byteLength;
  }
  return out;
}

const folder = (env: Env, userId: string) => `${env.SUPABASE_URL.replace(/\/+$/, "")}/storage/v1/object/public/logos/${userId}/`;

/** Liegt `url` im Ordner dieses Kontos im Speicher `logos`? Dieselbe Regel wie in submit_listing. */
export function isOwnLogo(env: Env, url: string, userId: string): boolean {
  const prefix = folder(env, userId);
  return url.startsWith(prefix) && /^[A-Za-z0-9._-]{1,120}$/.test(url.slice(prefix.length));
}

/** Holt das Logo und legt es im Ordner des Kontos ab. path ist null, wenn nichts hochgeladen wurde. */
export async function importLogo(env: Env, admin: SupabaseClient, userId: string, raw: string): Promise<LogoResult> {
  const fail = (error: string): LogoResult => ({ ok: false, error: `logo: ${error}` });
  const given = raw.trim();
  if (isOwnLogo(env, given, userId)) return { ok: true, url: given, path: null };

  let cur = safeUrl(given);
  if (!cur) return fail("logo_url must be a public https address without a port, such as https://example.com/logo.png.");

  let bytes: Uint8Array | null = null;
  for (let hop = 0; cur && hop <= MAX_HOPS; hop++) {
    let res: Response;
    try {
      res = await fetch(cur.href, {
        redirect: "manual",
        signal: AbortSignal.timeout(FETCH_MS),
        headers: { "User-Agent": UA, Accept: "image/png,image/webp,image/jpeg;q=0.9,*/*;q=0.1" },
      });
    } catch {
      return fail(`could not download ${cur.href} (network error or timeout).`);
    }
    if ([301, 302, 303, 307, 308].includes(res.status)) {
      await res.body?.cancel().catch(() => undefined);
      const to = res.headers.get("location");
      let next: URL | null = null;
      try {
        next = to ? safeUrl(new URL(to, cur).href) : null;
      } catch {
        next = null;
      }
      if (!next) return fail("the logo address redirects to an address that is not a public https address.");
      cur = next;
      continue;
    }
    if (res.status !== 200) {
      await res.body?.cancel().catch(() => undefined);
      return fail(`could not download ${cur.href} (HTTP ${res.status}).`);
    }
    const said = Number(res.headers.get("content-length") ?? "");
    if (Number.isFinite(said) && said > LOGO_MAX_BYTES) {
      await res.body?.cancel().catch(() => undefined);
      return fail("the image is larger than 2 MB.");
    }
    bytes = await readCapped(res, LOGO_MAX_BYTES);
    if (!bytes) return fail("the image is larger than 2 MB or the download broke off.");
    break;
  }
  if (!bytes) return fail("the logo address redirects too often.");

  const kind = imageKind(bytes);
  if (!kind) return fail("the file is not a PNG, JPEG or WebP image. SVG and ICO are not taken.");
  if (kind.ext === "png") {
    const s = pngSize(bytes);
    if (s.w < MIN_SIDE || s.h < MIN_SIDE) return fail(`the image is ${s.w}x${s.h} px; a logo needs at least ${MIN_SIDE} px on each side, a favicon is not enough.`);
  }

  const path = `${userId}/${Date.now()}-${Math.random().toString(36).slice(2, 10)}.${kind.ext}`;
  const { error } = await admin.storage.from("logos").upload(path, bytes, {
    contentType: kind.mime,
    upsert: false,
    cacheControl: "31536000, immutable",
  });
  if (error) {
    console.error("[logo] upload:", error.message);
    return fail("the upload to Tulimoa failed. Try again later.");
  }
  return { ok: true, url: admin.storage.from("logos").getPublicUrl(path).data.publicUrl, path };
}

/** Nimmt ein gerade hochgeladenes Logo wieder weg (die Einreichung kam nicht an). Fehler bleiben still. */
export async function dropLogo(admin: SupabaseClient, path: string | null): Promise<void> {
  if (!path) return;
  const { error } = await admin.storage.from("logos").remove([path]);
  if (error) console.error("[logo] remove:", error.message);
}
