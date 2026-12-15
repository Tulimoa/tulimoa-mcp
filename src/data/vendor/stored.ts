// Teilkopie aus tulimoa-astro-party/src/lib/score/stored.ts (Commit 27d0cae), Stand 2026-12-15.
// Übernommen: StoredBlock, StoredScore, num, DAY, storedOf, utcDayOf, scoreDayOf, withStored (Zeilen 18 bis 92, unverändert).
// Weggelassen: followOf (Do-follow zeigt der MCP-Server nicht), driftOf, noMarkColumn, markedScoreRows.
// Hier nicht von Hand ändern: dort ändern und neu kopieren. scripts/check-vendor.mjs vergleicht beide Fassungen.
import { VERSION } from './model';
import type { ScoreResult } from './compute';

type Row = Record<string, any>;

/** Ein Block, wie listing_scores.blocks ihn speichert. */
export interface StoredBlock { got: number; max: number; pending: number }

/** Eine Zeile aus listing_scores, geprüft. */
export interface StoredScore {
  total: number;
  pending: number;
  blocks: Record<string, StoredBlock>;
  /** Wann der Prüfer den Wert gerechnet hat (ISO). Sein Tag ist der Stichtag der abgeleiteten Zeilen. */
  computedAt: string;
  /** Markierung des Auslösers: Seit dem Speichern hat sich etwas geändert, der Prüfer rechnet gleich neu. Ohne die SQL null. */
  dirtyAt: string | null;
}

const num = (v: unknown): number | null => {
  const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() !== '' ? Number(v) : NaN;
  return Number.isFinite(n) ? n : null;
};
const DAY = /^\d{4}-\d{2}-\d{2}/;

/**
 * Eine Zeile aus listing_scores als gespeicherter Wert, sonst null: fehlt, andere Modellversion, Platzhalter des
 * Auslösers (blocks leer, total 0, computed_at 1970: ein Listing mit ersten Prüfzeilen, das der Prüfer noch nicht
 * gerechnet hat) oder keine gültige Zahl. Ohne gespeicherten Wert rechnen die Anzeigen wie bisher selbst.
 */
export function storedOf(row: Row | null | undefined, version: string = VERSION): StoredScore | null {
  if (!row || row.model_version !== version) return null;
  const total = num(row.total);
  const pending = num(row.pending);
  if (total === null || pending === null || total < 0 || total > 10) return null;
  const raw = row.blocks && typeof row.blocks === 'object' && !Array.isArray(row.blocks) ? (row.blocks as Row) : null;
  if (!raw || Object.keys(raw).length === 0) return null;
  const blocks: Record<string, StoredBlock> = {};
  for (const [k, b] of Object.entries(raw)) {
    const got = num(b?.got); const max = num(b?.max); const p = num(b?.pending);
    if (got === null || max === null || p === null) return null;
    blocks[k] = { got, max, pending: p };
  }
  const computedAt = typeof row.computed_at === 'string' && DAY.test(row.computed_at) ? row.computed_at : null;
  if (!computedAt || Number.isNaN(Date.parse(computedAt)) || computedAt.startsWith('1970-')) return null;
  const dirtyAt = typeof row.dirty_at === 'string' && row.dirty_at ? row.dirty_at : null;
  return { total, pending, blocks, computedAt, dirtyAt };
}

/** Tag in UTC eines Zeitpunkts aus der Datenbank (auch mit Versatz wie +00:00). */
export const utcDayOf = (iso: string): string => new Date(Date.parse(iso)).toISOString().slice(0, 10);

/**
 * Stichtag der abgeleiteten Zeilen: der Tag (UTC), an dem der gespeicherte Wert gerechnet wurde. Ohne gespeicherten
 * Wert `today`. Läge er nach `today` (Uhr), gilt `today`.
 */
export function scoreDayOf(stored: StoredScore | null, today: string): string {
  if (!stored) return today;
  const d = utcDayOf(stored.computedAt);
  return d > today ? today : d;
}

/**
 * Der Score mit allem, was listing_scores speichert: Summe, offene Punkte und je Block got und pending. Zeilen und
 * Gruppen bleiben gerechnet (sie stehen nicht in der Tabelle). Ohne gespeicherten Wert der gerechnete, unverändert.
 */
export function withStored(score: ScoreResult, stored: StoredScore | null): ScoreResult {
  if (!stored) return score;
  return {
    ...score,
    total: stored.total,
    pending: stored.pending,
    blocks: score.blocks.map((b) => {
      const s = stored.blocks[b.key];
      return s ? { ...b, got: s.got, pending: s.pending } : b;
    }),
  };
}
