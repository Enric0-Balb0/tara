/**
 * Misura del costo di SQLCipher (RNF-15, audit sezione 7.2): importazione del catalogo e
 * ricerca (RNF-02, meno di 200 ms) sullo stesso snapshot, con un database in chiaro e uno
 * cifrato. Solo per le build di sviluppo; si lancia dal profilo, sul telefono.
 *
 * Nella stessa build con SQLCipher, un database aperto senza chiave è SQLite normale e uno
 * aperto con la chiave è cifrato: il confronto è alla pari. I file di prova hanno nomi propri
 * e una chiave casuale propria, mai quella dell'app. Logica pura: apertura, rimozione, orologio
 * e chiave arrivano da fuori; la colla è `cipherBenchmarkPorts.ts`.
 */
import { replaceCatalog, searchFoods } from '../catalogStore';
import { initDatabase } from './schema';
import type { SqlDatabase } from './sql';

/** Ricerche tipiche: alimenti di tutti i giorni, quelli che si cercano più spesso. */
export const DEFAULT_QUERIES: readonly string[] = [
  'pollo',
  'riso',
  'uovo',
  'pasta',
  'mela',
  'latte',
  'tonno',
  'pane',
];

export const PLAIN_NAME = 'bench-plain.db';
export const CIPHER_NAME = 'bench-cipher.db';

export type BenchDatabase = SqlDatabase & { close(): Promise<void> };

export interface VariantResult {
  importMs: number;
  searchMedianMs: number;
  searchP95Ms: number;
  searches: number;
}

export interface BenchmarkResult {
  plain: VariantResult;
  cipher: VariantResult;
}

export interface BenchmarkOptions {
  snapshotText: string;
  /** Apre il file di prova (key null: in chiaro) già pronto per le transazioni esclusive. */
  openBench: (name: string, key: string | null) => Promise<BenchDatabase>;
  removeBench: (name: string) => Promise<void>;
  randomKeyHex: () => Promise<string>;
  now: () => number;
  queries?: readonly string[];
  rounds?: number;
  /** Predefinito true: la variante cifrata si ferma se la build non ha SQLCipher. */
  requireCipher?: boolean;
}

/** Percentile a rango più vicino su valori già ordinati (p tra 0 e 1). */
function percentile(sorted: number[], p: number): number {
  const rank = Math.max(1, Math.ceil(p * sorted.length));
  return sorted[rank - 1] ?? 0;
}

function median(sorted: number[]): number {
  const middle = sorted.length / 2;
  if (sorted.length % 2 === 1) return sorted[Math.floor(middle)] ?? 0;
  return ((sorted[middle - 1] ?? 0) + (sorted[middle] ?? 0)) / 2;
}

async function runVariant(
  options: BenchmarkOptions,
  name: string,
  key: string | null,
): Promise<VariantResult> {
  const { snapshotText, openBench, removeBench, now, queries, rounds } = {
    queries: DEFAULT_QUERIES,
    rounds: 5,
    ...options,
  };
  await removeBench(name);
  try {
    const db = await openBench(name, key);
    try {
      await initDatabase(db, {
        key,
        requireCipher: key !== null && options.requireCipher !== false,
      });
      const importStart = now();
      await replaceCatalog(db, snapshotText, {
        etag: null,
        syncedAt: new Date(0).toISOString(),
      });
      const importMs = now() - importStart;

      const durations: number[] = [];
      for (let round = 0; round < rounds; round++) {
        for (const query of queries) {
          const start = now();
          await searchFoods(db, query, null);
          durations.push(now() - start);
        }
      }
      durations.sort((a, b) => a - b);
      return {
        importMs,
        searchMedianMs: median(durations),
        searchP95Ms: percentile(durations, 0.95),
        searches: durations.length,
      };
    } finally {
      await db.close();
    }
  } finally {
    await removeBench(name);
  }
}

/** In chiaro e poi cifrato, uno dopo l'altro; i file di prova spariscono sempre. */
export async function runCipherBenchmark(
  options: BenchmarkOptions,
): Promise<BenchmarkResult> {
  const plain = await runVariant(options, PLAIN_NAME, null);
  const cipher = await runVariant(
    options,
    CIPHER_NAME,
    await options.randomKeyHex(),
  );
  return { plain, cipher };
}

const ms = (value: number, digits: number) => `${value.toFixed(digits)}ms`;

function change(plain: number, cipher: number): string {
  if (plain === 0) return 'n/d';
  const pct = ((cipher - plain) / plain) * 100;
  return `${pct >= 0 ? '+' : ''}${pct.toFixed(1)}%`;
}

/** Una riga sola, da cercare nel logcat con `TARA_BENCH`. */
export function formatBenchmark({ plain, cipher }: BenchmarkResult): string {
  return (
    `TARA_BENCH import plain=${ms(plain.importMs, 0)} cipher=${ms(cipher.importMs, 0)} ` +
    `(${change(plain.importMs, cipher.importMs)}) | search median ` +
    `plain=${ms(plain.searchMedianMs, 1)} cipher=${ms(cipher.searchMedianMs, 1)} p95 ` +
    `plain=${ms(plain.searchP95Ms, 1)} cipher=${ms(cipher.searchP95Ms, 1)}`
  );
}
