import { describe, expect, it } from 'vitest';

import {
  DEFAULT_QUERIES,
  formatBenchmark,
  runCipherBenchmark,
  type BenchDatabase,
  type BenchmarkResult,
} from './cipherBenchmark';
import { openTestDatabase } from '../testing/nodeDatabase';
import { snapshotText } from '../testing/snapshot';

const KEY = 'ab'.repeat(32);

function setup() {
  const opened: { name: string; key: string | null }[] = [];
  const removed: string[] = [];
  let closed = 0;
  return {
    opened,
    removed,
    closedCount: () => closed,
    ports: {
      snapshotText: snapshotText(),
      openBench: async (
        name: string,
        key: string | null,
      ): Promise<BenchDatabase> => {
        opened.push({ name, key });
        return {
          ...openTestDatabase(),
          close: async () => {
            closed += 1;
          },
        };
      },
      removeBench: async (name: string) => {
        removed.push(name);
      },
      randomKeyHex: async () => KEY,
      // Ogni lettura dell'orologio avanza di 2 ms: ogni misura dura esattamente 2 ms.
      now: (() => {
        let t = 0;
        return () => (t += 2);
      })(),
      requireCipher: false,
    },
  };
}

describe('runCipherBenchmark', () => {
  it('misura importazione e ricerca di entrambe le varianti, con file e chiavi separati', async () => {
    const { ports, opened, removed, closedCount } = setup();
    const result = await runCipherBenchmark({
      ...ports,
      queries: ['albume', 'caffe'],
      rounds: 3,
    });

    expect(opened).toEqual([
      { name: 'bench-plain.db', key: null },
      { name: 'bench-cipher.db', key: KEY },
    ]);
    expect(result.plain).toEqual({
      importMs: 2,
      searchMedianMs: 2,
      searchP95Ms: 2,
      searches: 6,
    });
    expect(result.cipher).toEqual(result.plain);
    expect(closedCount()).toBe(2);
    // Prima e dopo ogni variante.
    expect(removed).toEqual([
      'bench-plain.db',
      'bench-plain.db',
      'bench-cipher.db',
      'bench-cipher.db',
    ]);
  });

  it('calcola mediana e 95° percentile dai tempi misurati', async () => {
    const { ports } = setup();
    // L'importazione dura 10 ms, poi le ricerche durano 1, 2, 3, ... 20 ms.
    const durations = [10, ...Array.from({ length: 20 }, (_, i) => i + 1)];
    let t = 0;
    let read = 0;
    const now = () => {
      const call = read++;
      if (call % 2 === 0) return t;
      t += durations[Math.floor(call / 2) % durations.length] ?? 0;
      return t;
    };
    const result = await runCipherBenchmark({
      ...ports,
      now,
      queries: ['albume'],
      rounds: 20,
    });
    expect(result.plain.importMs).toBe(10);
    expect(result.plain.searches).toBe(20);
    expect(result.plain.searchMedianMs).toBe(10.5);
    expect(result.plain.searchP95Ms).toBe(19);
  });

  it('toglie i file anche se la variante in chiaro fallisce, senza passare alla seconda', async () => {
    const { ports, removed, closedCount } = setup();
    const failing = {
      ...ports,
      snapshotText: 'non è uno snapshot',
    };
    await expect(runCipherBenchmark(failing)).rejects.toThrow();
    expect(removed).toEqual(['bench-plain.db', 'bench-plain.db']);
    expect(closedCount()).toBe(1);
  });

  it('pretende SQLCipher nella variante cifrata, e pulisce lo stesso', async () => {
    const { ports, removed } = setup();
    await expect(
      runCipherBenchmark({ ...ports, requireCipher: true }),
    ).rejects.toThrow(/SQLCipher/);
    expect(removed.at(-1)).toBe('bench-cipher.db');
  });

  it('usa otto cibi comuni come ricerche predefinite', async () => {
    expect(DEFAULT_QUERIES).toHaveLength(8);
    const { ports } = setup();
    const result = await runCipherBenchmark({ ...ports, requireCipher: false });
    expect(result.plain.searches).toBe(8 * 5);
  });
});

describe('formatBenchmark', () => {
  const result: BenchmarkResult = {
    plain: {
      importMs: 1000,
      searchMedianMs: 1.1,
      searchP95Ms: 2,
      searches: 40,
    },
    cipher: {
      importMs: 1054,
      searchMedianMs: 1.25,
      searchP95Ms: 2.5,
      searches: 40,
    },
  };

  it('scrive una riga sola, facile da trovare nel logcat', () => {
    const line = formatBenchmark(result);
    expect(line).toBe(
      'TARA_BENCH import plain=1000ms cipher=1054ms (+5.4%) | search median plain=1.1ms cipher=1.3ms p95 plain=2.0ms cipher=2.5ms',
    );
    expect(line).not.toContain('\n');
  });

  it('mostra un calo con il segno meno', () => {
    const faster = { ...result, cipher: { ...result.cipher, importMs: 900 } };
    expect(formatBenchmark(faster)).toContain('cipher=900ms (-10.0%)');
  });
});
