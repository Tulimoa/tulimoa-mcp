// Lesen aus Supabase über PostgREST mit dem öffentlichen Anon-Schlüssel, nur GET. Jede Tabelle seitenweise in Schritten
// von 1000 über every() (Kopie von every-row.ts): feste Reihenfolge, Gesamtzahl per Prefer: count=exact, Abbruch, wenn
// am Ende Zeilen fehlen. So schneidet PostgREST nie still bei 1000 Zeilen ab (Regel „Supabase immer seitenweise lesen“).
// Ohne supabase-js, damit dieselbe Datei im Worker und im Node-Test (scripts/test-read.mjs) läuft.
import { every, PAGE } from './vendor/every-row';

type Row = Record<string, any>;

/** Nur diese zwei Werte braucht das Lesen. Beide sind öffentlich (wrangler.jsonc vars). */
export interface ReadEnv {
  SUPABASE_URL: string;
  SUPABASE_ANON_KEY: string;
}

/** Zeit je Abruf, danach Abbruch. Die Tools melden dann busy:, nie den Text der Datenbank. */
const TIMEOUT_MS = 8000;

/** Gesamtzahl aus Content-Range („0-999/3608“ oder „*\/0“). */
function countOf(range: string | null): number | null {
  const m = /\/(\d+)\s*$/.exec(range ?? '');
  return m ? Number(m[1]) : null;
}

/**
 * Alle Zeilen einer Tabelle oder Sicht. `query` ist der PostgREST-Teil nach dem Fragezeichen und muss eine Reihenfolge
 * mit eindeutiger letzter Spalte enthalten (order=...), sonst springen Zeilen zwischen den Seiten.
 */
export async function readAll(env: ReadEnv, table: string, query: string): Promise<Row[]> {
  if (!/(^|&)order=/.test(query)) throw new Error(`${table}: query without order`);
  const base = env.SUPABASE_URL.replace(/\/+$/, '');
  return every<Row>(async (from, to) => {
    const res = await fetch(`${base}/rest/v1/${table}?${query}`, {
      method: 'GET',
      headers: {
        apikey: env.SUPABASE_ANON_KEY,
        Authorization: `Bearer ${env.SUPABASE_ANON_KEY}`,
        Accept: 'application/json',
        Range: `${from}-${Math.min(to, from + PAGE - 1)}`,
        'Range-Unit': 'items',
        Prefer: 'count=exact',
      },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!res.ok) {
      const body = await res.text().catch(() => '');
      return { data: null, error: { message: `HTTP ${res.status} ${body.slice(0, 200)}` }, count: null };
    }
    const data = (await res.json()) as Row[];
    return { data: Array.isArray(data) ? data : [], error: null, count: countOf(res.headers.get('content-range')) };
  }, table);
}

/** Wie readAll, aber mit einem in-Filter über viele Werte, in Stücken zu je `size` (die Adresse bleibt kurz). */
export async function readIn(env: ReadEnv, table: string, column: string, values: string[], query: string, size = 100): Promise<Row[]> {
  const uniq = [...new Set(values.filter((v) => /^[0-9a-f-]{36}$/i.test(v)))];
  const out: Row[] = [];
  for (let i = 0; i < uniq.length; i += size) {
    const part = uniq.slice(i, i + size);
    out.push(...(await readAll(env, table, `${query}&${column}=in.(${part.join(',')})`)));
  }
  return out;
}
