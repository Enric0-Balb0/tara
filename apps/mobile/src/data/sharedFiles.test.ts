import { describe, expect, it } from 'vitest';

import {
  clearSharedFiles,
  type CacheEntry,
  SHARED_DIR,
  sharedFileName,
  SNAPSHOT_PREFIX,
} from './sharedFiles';

/** La cartella della cache finta: registra le voci tolte; `failOn` ne fa fallire alcune. */
function cache(names: string[], failOn: (name: string) => boolean = () => false) {
  const removed: string[] = [];
  const entries: CacheEntry[] = names.map((name) => ({
    name,
    async remove() {
      if (failOn(name)) throw new Error(`non cancellato: ${name}`);
      removed.push(name);
    },
  }));
  return { removed, ports: { list: async () => entries } };
}

describe('clearSharedFiles', () => {
  it('toglie la cartella tara-share e le immagini di react-native-view-shot, nient’altro', async () => {
    const c = cache([
      SHARED_DIR,
      `${SNAPSHOT_PREFIX}123.png`,
      `${SNAPSHOT_PREFIX}456.jpg`,
      'http-cache',
      'tara-share-vecchia',
      'altro-ReactNative-snapshot-image.png',
    ]);
    await clearSharedFiles(c.ports);
    expect(c.removed).toEqual([SHARED_DIR, `${SNAPSHOT_PREFIX}123.png`, `${SNAPSHOT_PREFIX}456.jpg`]);
  });

  it('con la cache senza file condivisi non fa niente', async () => {
    const c = cache(['http-cache']);
    await clearSharedFiles(c.ports);
    expect(c.removed).toEqual([]);
  });

  it('se un file non si cancella prova comunque gli altri, poi lo dice', async () => {
    const c = cache([SHARED_DIR, `${SNAPSHOT_PREFIX}1.png`, `${SNAPSHOT_PREFIX}2.png`], (name) =>
      name.endsWith('1.png'),
    );
    const failure = await clearSharedFiles(c.ports).catch((error: unknown) => error);
    expect(c.removed).toEqual([SHARED_DIR, `${SNAPSHOT_PREFIX}2.png`]);
    expect(failure).toBeInstanceOf(Error);
    expect((failure as Error).message).toMatch(/1 file condivis/);
    expect((failure as Error).cause).toEqual(new Error(`non cancellato: ${SNAPSHOT_PREFIX}1.png`));
  });

  it('se la cache non si legge arriva l’errore', async () => {
    await expect(
      clearSharedFiles({ list: () => Promise.reject(new Error('cache illeggibile')) }),
    ).rejects.toThrow('cache illeggibile');
  });
});

describe('sharedFileName', () => {
  it('accetta un nome semplice', () => {
    expect(sharedFileName('tara-export-2026-12-06.json')).toBe('tara-export-2026-12-06.json');
  });

  it('rifiuta nomi che uscirebbero dalla cartella condivisa', () => {
    for (const name of ['', '.', '..', '../x.json', 'a/b.json', 'a\\b.json']) {
      expect(() => sharedFileName(name), name).toThrow(/nome/);
    }
  });
});
