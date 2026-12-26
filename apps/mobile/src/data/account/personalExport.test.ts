import { beforeEach, describe, expect, it, vi } from 'vitest';

import { grantConsent, revokeConsent } from './consentStore';
import {
  exportFileName,
  SharingUnavailableError,
  sharePersonalExport,
  type ShareablePorts,
} from './personalExport';
import { exportPersonalData, type PersonalExport } from './privacyStore';
import { initDatabase } from '../database/schema';
import type { SqlDatabase } from '../database/sql';
import { openTestDatabase } from '../testing/nodeDatabase';
import { setWeight } from '../weightStore';

const USER = '0195f1a2-0000-7000-8000-000000000001';
const NOW = new Date(2026, 10, 28, 23, 45); // ora locale: il nome usa il giorno locale

let db: SqlDatabase;

beforeEach(async () => {
  db = openTestDatabase();
  await initDatabase(db);
});

/** Porte finte che registrano cosa succede, in ordine; ciascuna si può far fallire. */
function fakePorts(overrides: Partial<ShareablePorts> = {}) {
  const log = {
    steps: [] as string[],
    written: [] as { name: string; text: string }[],
    shared: [] as string[],
  };
  const ports: ShareablePorts = {
    isSharingAvailable: async () => true,
    clearPrevious: async () => {
      log.steps.push('clear');
    },
    writeFile: async (name, text) => {
      log.steps.push('write');
      log.written.push({ name, text });
      return { uri: `file:///cache/tara-share/${name}` };
    },
    share: async (uri) => {
      log.steps.push('share');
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

  it('dopo la revoca del consenso esporta tutto, revoca compresa, senza usare la rete', async () => {
    await grantConsent(db, USER, NOW, null);
    await setWeight(db, USER, '2026-11-28', 80, NOW);
    await revokeConsent(db, USER, NOW);
    const fetch = vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('offline'));
    const { ports, log } = fakePorts();
    await sharePersonalExport({ db, userId: USER, now: NOW, ...ports });
    expect(fetch).not.toHaveBeenCalled();
    fetch.mockRestore();
    const { tables } = JSON.parse(log.written[0]!.text) as PersonalExport;
    expect(tables.consent_record).toEqual([
      expect.objectContaining({ user_id: USER, revoked_at: NOW.toISOString() }),
    ]);
    expect(tables.weight_entry).toHaveLength(1);
    expect(log.shared).toHaveLength(1);
  });

  it('toglie i file dell’export precedente prima di scrivere il nuovo, e lascia il nuovo dopo la condivisione', async () => {
    // Su Android l'app scelta può leggere il file dopo che shareAsync è già tornato: il file
    // resta fino al prossimo export o all'uscita.
    const { ports, log } = fakePorts();
    await sharePersonalExport({ db, userId: USER, now: NOW, ...ports });
    expect(log.steps).toEqual(['clear', 'write', 'share']);
  });

  it('se la condivisione fallisce rilancia l’errore', async () => {
    const boom = new Error('share fallita');
    const { ports } = fakePorts({
      share: async () => {
        throw boom;
      },
    });
    await expect(sharePersonalExport({ db, userId: USER, now: NOW, ...ports })).rejects.toBe(boom);
  });

  it('se i file precedenti non si tolgono l’export va avanti (li toglie l’uscita)', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const { ports, log } = fakePorts({
      clearPrevious: async () => {
        throw new Error('cache occupata');
      },
    });
    await sharePersonalExport({ db, userId: USER, now: NOW, ...ports });
    expect(log.steps).toEqual(['write', 'share']);
    expect(warn).toHaveBeenCalledOnce();
    warn.mockRestore();
  });

  it('senza condivisione disponibile lancia un errore e non tocca i file', async () => {
    const { ports, log } = fakePorts({ isSharingAvailable: async () => false });
    await expect(
      sharePersonalExport({ db, userId: USER, now: NOW, ...ports }),
    ).rejects.toBeInstanceOf(SharingUnavailableError);
    expect(log.steps).toEqual([]);
  });
});
