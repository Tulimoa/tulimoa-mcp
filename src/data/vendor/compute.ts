// Kopie aus tulimoa-astro-party/src/lib/score/compute.ts (Commit 27d0cae), Stand 2026-12-15.
// Hier nicht von Hand ändern: dort ändern und neu kopieren. scripts/check-vendor.mjs vergleicht beide Fassungen.
// Unverändert bis auf diesen Kopf und den Import ohne Endung .ts (tsconfig des Workers).

// Rechnet aus gespeicherten Tatsachen den Wert eines Listings.
// Eingabe sind nur Tatsachen je Zeile: ja, nein, ausstehend, dazu Messwerte.
// Ausgabe ist der Wert mit Aufschlüsselung. Keine Seite rechnet Punkte selbst.
import { BLOCKS, GROUPS, MAX, VERSION, type Line, type BlockKey, type GroupKey } from './model';

export type FactState = 'yes' | 'no' | 'pending';
export interface Fact {
  state: FactState;
  /** Messwert bei Stufen-Zeilen: Sekunden, Anzahl oder Tage. */
  value?: number;
  /** Was Tulimoa gefunden hat, ein kurzer Satz für die Seite. */
  found?: string;
  /** Adresse, an der es gefunden wurde. */
  source?: string;
  /** Datum der Prüfung, YYYY-MM-DD. */
  checkedAt?: string;
}
export type Facts = Partial<Record<string, Fact>>;

export interface ScoreInput {
  facts: Facts;
}

export interface LineResult {
  key: string; label: string; kind: Line['kind']; help: string;
  max: number; got: number; state: FactState;
  value?: number; found?: string; source?: string; checkedAt?: string;
  /** Bei Stufen-Zeilen: die erreichte Stufe als Text. */
  tier?: string;
}
export interface BlockResult { key: BlockKey; group: GroupKey; label: string; intro: string; max: number; got: number; pending: number; lines: LineResult[] }
export interface GroupResult { key: GroupKey; label: string; max: number; got: number; pending: number }
export interface ScoreResult {
  version: string;
  total: number;
  max: number;
  /** Punkte, über die noch ein Test entscheidet. */
  pending: number;
  blocks: BlockResult[];
  groups: Record<GroupKey, GroupResult>;
}

const r1 = (n: number) => Math.round(n * 10) / 10;

function lineResult(line: Line, fact: Fact | undefined): LineResult {
  const base = { key: line.key, label: line.label, kind: line.kind, help: line.help, max: line.points, found: fact?.found, source: fact?.source, checkedAt: fact?.checkedAt };
  const state: FactState = fact?.state ?? 'pending';
  if (line.kind === 'bool') return { ...base, state, got: state === 'yes' ? line.points : 0 };

  // Stufen: Messwert gegen die Grenzen. Ohne Messwert zählt der Zustand.
  if (state === 'pending' || fact?.value === undefined) return { ...base, state: state === 'yes' ? 'pending' : state, got: 0 };
  const v = fact.value;
  const hit = line.tiers.find((t) => (line.better === 'lower' ? v <= t.limit : v >= t.limit));
  return { ...base, value: v, state: hit ? 'yes' : 'no', got: hit?.points ?? 0, tier: hit?.label };
}

export function computeScore(input: ScoreInput): ScoreResult {
  const { facts } = input;
  const blocks: BlockResult[] = BLOCKS.map((b) => {
    let lines = b.lines.map((l) => lineResult(l, facts[l.key]));
    // Ohne gehaltenes Versprechen gibt es keine Zeit bis zum Ergebnis.
    if (b.key === 'wow') {
      const kept = lines.find((l) => l.key === 'wow.kept')!;
      if (kept.state !== 'yes') lines = lines.map((l) => (l.key === 'wow.time' ? { ...l, state: kept.state, got: 0, value: undefined, tier: undefined } : l));
    }
    return {
      key: b.key, group: b.group, label: b.label, intro: b.intro, max: b.max,
      got: r1(lines.reduce((s, l) => s + l.got, 0)),
      pending: r1(lines.filter((l) => l.state === 'pending').reduce((s, l) => s + l.max, 0)),
      lines,
    };
  });

  const groups = Object.fromEntries(
    GROUPS.map((g) => {
      const own = blocks.filter((b) => b.group === g.key);
      return [g.key, { key: g.key, label: g.label, max: g.max, got: r1(own.reduce((s, b) => s + b.got, 0)), pending: r1(own.reduce((s, b) => s + b.pending, 0)) }];
    }),
  ) as Record<GroupKey, GroupResult>;

  const raw = groups.tryout.got + groups.active.got + groups.reviews.got;
  return {
    version: VERSION,
    total: r1(Math.max(0, raw)),
    max: MAX,
    pending: r1(blocks.reduce((s, b) => s + b.pending, 0)),
    blocks,
    groups,
  };
}
