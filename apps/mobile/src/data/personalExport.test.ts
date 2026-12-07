import { beforeEach, describe, expect, it } from 'vitest';

import {
  exportFileName,
  SharingUnavailableError,
  sharePersonalExport,
  type ShareablePorts,
} from './personalExport';
import { exportPersonalData } from './privacyStore';
import { initDatabase } from './schema';
import type { SqlDatabase } from './sql';
import { openTestDatabase } from './testing/nodeDatabase';

const USER = '0195f1a2-0000-7000-8000-000000000001';
const NOW = new Date(2026, 10, 28, 23, 45); // ora locale: il nome usa il giorno locale

let db: SqlDatabase;

beforeEach(async () => {
  db = openTestDatabase();
  await initDatabase(db);
});

/** Porte finte che registrano cosa succede; ciascuna si può far fallire. */
function fakePorts(overrides: Partial<ShareablePorts> = {}) {
  const log = {
    written: [] as { name: string; text: string }[],
    shared: [] as string[],
    removed: 0,
  };
  const ports: ShareablePorts = {
    isSharingAvailable: async () => true,
    writeFile: async (name, text) => {
      log.written.push({ name, text });
      return {
        uri: `file:///cache/tara-share/${name}`,
        remove: () => {
          log.removed += 1;
        },
      };
    },
    share: async (uri) => {
      log.shared.push(uri);
    },
    ...overrides,
  };
  return { ports, log };
}

describe('exportFileName', () => {
  it('usa il giorno locale', () => {
    expect(exportFileName(NOW)).toBe('tara-export-2026-11-28.json');
  });

  it('dopo mezzanotte locale resta il giorno locale, non quello UTC', () => {
    expect(exportFileName(new Date(2026, 10, 28, 0, 30))).toBe('tara-export-2026-11-28.json');
  });
});

describe('sharePersonalExport', () => {
  it('scrive il JSON dell’export e lo condivide', async () => {
    const { ports, log } = fakePorts();
    await sharePersonalExport({ db, userId: USER, now: NOW, ...ports });
    const expected = JSON.stringify(await exportPersonalData(db, USER, NOW), null, 2);
    expect(log.written).toEqual([{ name: 'tara-export-2026-11-28.json', text: expected }]);
    expect(log.shared).toEqual(['file:///cache/tara-share/tara-export-2026-11-28.json']);
  });

  it('cancella il file dopo la condivisione', async () => {
    const { ports, log } = fakePorts();
    await sharePersonalExport({ db, userId: USER, now: NOW, ...ports });
    expect(log.removed).toBe(1);
  });

  it('cancella il file anche se la condivisione fallisce, e rilancia l’errore', async () => {
    const boom = new Error('share fallita');
    const { ports, log } = fakePorts({
      share: async () => {
        throw boom;
      },
    });
    await expect(sharePersonalExport({ db, userId: USER, now: NOW, ...ports })).rejects.toBe(boom);
    expect(log.removed).toBe(1);
  });

  it('un errore nel cancellare non nasconde l’esito della condivisione', async () => {
    const failingRemove = fakePorts({
      writeFile: async (name) => ({
        uri: `file:///${name}`,
        remove: () => {
          throw new Error('remove fallita');
        },
      }),
    });
    await expect(
      sharePersonalExport({
        db,
        userId: USER,
        now: NOW,
        ...failingRemove.ports,
      }),
    ).resolves.toBeUndefined();

    const boom = new Error('share fallita');
    const both = fakePorts({
      writeFile: async (name) => ({
        uri: `file:///${name}`,
        remove: () => {
          throw new Error('remove fallita');
        },
      }),
      share: async () => {
        throw boom;
      },
    });
    await expect(sharePersonalExport({ db, userId: USER, now: NOW, ...both.ports })).rejects.toBe(
      boom,
    );
  });

  it('senza condivisione disponibile lancia un errore e non scrive nulla', async () => {
    const { ports, log } = fakePorts({ isSharingAvailable: async () => false });
    await expect(
      sharePersonalExport({ db, userId: USER, now: NOW, ...ports }),
    ).rejects.toBeInstanceOf(SharingUnavailableError);
    expect(log.written).toEqual([]);
    expect(log.shared).toEqual([]);
  });
});
