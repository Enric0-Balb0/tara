import { beforeEach, describe, expect, it } from 'vitest';

import { catalogInfo, replaceCatalog } from '../catalogStore';
import { grantConsent, latestConsent } from '../account/consentStore';
import { addEntry, ensureMealSlots, entriesForDay, type MealSlot } from '../diaryStore';
import { wipePersonalData } from '../account/privacyStore';
import { initDatabase } from './schema';
import { initialPullKey } from '../sync/syncRestore';
import { runSignOut, SignOutError } from '../account/session';
import { openTestDatabase } from '../testing/nodeDatabase';
import { snapshotText } from '../testing/snapshot';
import { addWater, waterOn } from '../waterStore';
import { setWeight, weights } from '../weightStore';
import { type WriteGate, writeGate, WritesClosedError } from './writeGate';

const USER = '00000000-0000-7000-8000-000000000001';
const NOW = new Date('2026-12-22T10:00:00.000Z');
const TODAY = '2026-12-22';
const FOOD = {
  id: 'manuale-1',
  name: 'Riso',
  state: 'raw' as const,
  baseUnit: 'g' as const,
  nutrients: [],
};

let gate: WriteGate;
let slot: MealSlot;

/** Le scritture delle schermate: singole e in transazione. */
const water = () => addWater(gate.db, USER, TODAY, 250, NOW);
const weight = () => setWeight(gate.db, USER, TODAY, 80, NOW);
const entry = () =>
  addEntry(gate.db, {
    userId: USER,
    date: TODAY,
    mealSlotId: slot.id,
    food: FOOD,
    quantity: 80,
    now: NOW,
  });

/** Quante righe dell'utente restano tra voci, acqua e peso. */
async function left() {
  const [entries, ml, kg] = await Promise.all([
    entriesForDay(gate.direct, USER, TODAY),
    waterOn(gate.direct, USER, TODAY),
    weights(gate.direct, USER, TODAY, TODAY),
  ]);
  return { entries: entries.length, ml, weights: kg.length };
}
const NOTHING = { entries: 0, ml: 0, weights: 0 };

interface Hooks {
  wipe?: boolean;
  duringWipe?: () => Promise<void> | void;
  clearFiles?: () => Promise<void>;
  endSession?: () => Promise<void>;
}

/** "Esci", collegato come in `SessionProvider`: l'uscita riuscita dà l'evento SIGNED_OUT. */
function leave({ wipe = true, duringWipe, clearFiles, endSession }: Hooks = {}) {
  return runSignOut({
    wipe,
    userId: USER,
    refuseWrites: gate.closeWhile,
    wipeData: async (id) => {
      const wiping = wipePersonalData(gate.direct, id);
      await duringWipe?.();
      await wiping;
    },
    clearFiles: clearFiles ?? (async () => undefined),
    endSession: async () => {
      await endSession?.();
      gate.authChanged('SIGNED_OUT', false);
    },
  });
}

/** Il primo avvio dopo l'accesso: consenso, primo ripristino e pasti predefiniti. */
async function begin() {
  await grantConsent(gate.db, USER, NOW, null);
  await gate.db.runAsync('INSERT INTO sync_state VALUES (?, ?)', initialPullKey(USER), '1');
  slot = (await ensureMealSlots(gate.db, USER, NOW))[0]!;
}

async function expectRefused() {
  for (const write of [water, weight, entry]) {
    await expect(write()).rejects.toBeInstanceOf(WritesClosedError);
  }
}

beforeEach(async () => {
  gate = writeGate(openTestDatabase());
  await initDatabase(gate.direct);
  await begin();
});

describe('dalla pulizia all’uscita', () => {
  it('le scritture chieste durante la pulizia sono rifiutate e non restano', async () => {
    await leave({ duringWipe: expectRefused });
    expect(await left()).toEqual(NOTHING);
  });

  it('lo sono anche tra la pulizia e l’uscita, e dopo l’uscita', async () => {
    await leave({ clearFiles: expectRefused, endSession: expectRefused });
    await expectRefused();
    expect(await left()).toEqual(NOTHING);
  });

  it('ogni via di scrittura è rifiutata senza eseguire niente, e le letture no', async () => {
    await gate.closeWhile(async () => {
      let ran = false;
      const task = async () => {
        ran = true;
      };
      const writes = [
        () => gate.db.execAsync('DELETE FROM meal_slot'),
        () => gate.db.runAsync('DELETE FROM meal_slot'),
        () => gate.db.withTransactionAsync(task),
        () => gate.db.withExclusiveTransactionAsync(task),
      ];
      for (const write of writes) await expect(write()).rejects.toBeInstanceOf(WritesClosedError);
      expect(ran).toBe(false);
      const count = 'SELECT count(*) AS n FROM meal_slot';
      const row = await gate.db.getFirstAsync<{ n: number }>(count);
      expect(row?.n).toBeGreaterThan(0);
      expect(gate.db.getFirstSync(count)).toEqual(row);
      expect(await gate.db.getAllAsync(count)).toEqual([row]);
    });
  });

  it('le scritture chieste prima della pulizia riescono, e la pulizia le cancella', async () => {
    const asked = Promise.all([water(), weight(), entry()]);
    await leave();
    await asked;
    expect(await left()).toEqual(NOTHING);
  });

  it('un token rinnovato a metà pulizia non le riapre', async () => {
    await leave({
      clearFiles: async () => {
        gate.authChanged('TOKEN_REFRESHED', true);
        await expectRefused();
      },
    });
    expect(await left()).toEqual(NOTHING);
  });

  it('il catalogo si salva lo stesso', async () => {
    await leave({
      clearFiles: async () => {
        await replaceCatalog(gate.direct, snapshotText(), { etag: null, syncedAt: TODAY });
        await expectRefused();
      },
    });
    expect((await catalogInfo(gate.direct)).foodCount).toBeGreaterThan(0);
  });
});

describe('le scritture tornano possibili', () => {
  it.each<[string, Hooks]>([
    ['la pulizia', { duringWipe: () => Promise.reject(new Error('disco')) }],
    ['la cancellazione dei file', { clearFiles: () => Promise.reject(new Error('cache')) }],
    ['l’uscita', { endSession: () => Promise.reject(new Error('rete')) }],
  ])('se fallisce %s', async (_, hooks) => {
    await expect(leave(hooks)).rejects.toBeInstanceOf(SignOutError);
    await water();
    await weight();
    expect(await left()).toMatchObject({ ml: 250, weights: 1 });
  });

  it('dopo un nuovo accesso, anche con lo stesso account', async () => {
    await leave();
    await expectRefused();
    gate.authChanged('SIGNED_IN', true);
    await begin();
    await Promise.all([water(), weight(), entry()]);
    expect(await left()).toEqual({ entries: 1, ml: 250, weights: 1 });
    expect(latestConsent(gate.direct, USER)).not.toBeNull();
  });

  it('anche se si rientra mentre l’uscita aspetta ancora la rete', async () => {
    await gate.closeWhile(async () => {
      gate.authChanged('SIGNED_OUT', false);
      gate.authChanged('SIGNED_IN', true);
      await water();
    });
    await water();
    expect(await left()).toMatchObject({ ml: 500 });
  });

  it('se fallisce una pulizia dopo il rientro, con la prima uscita ancora appesa', async () => {
    let release!: () => void;
    const hanging = gate.closeWhile(async () => {
      gate.authChanged('SIGNED_OUT', false);
      await new Promise<void>((resolve) => {
        release = resolve;
      });
    });
    gate.authChanged('SIGNED_IN', true);
    await expect(leave({ clearFiles: () => Promise.reject(new Error('cache')) })).rejects.toThrow();
    await water();

    // La prima uscita, quando finisce, non riapre il cancello di una pulizia nuova.
    await gate.closeWhile(async () => {
      release();
      await hanging;
      await expectRefused();
    });
    await water();
    expect(await left()).toMatchObject({ ml: 500 });
  });

  it('se l’uscita finisce ma la sessione è ancora lì: l’app non resta bloccata', async () => {
    await gate.closeWhile(async () => undefined);
    await water();
    expect(await left()).toMatchObject({ ml: 250 });
  });

  it('solo quando sono finite tutte le pulizie in corso', async () => {
    let release!: () => void;
    const slow = gate.closeWhile(
      () =>
        new Promise<void>((resolve) => {
          release = resolve;
        }),
    );
    await gate.closeWhile(async () => undefined);
    await expectRefused();
    release();
    await slow;
    await water();
  });
});

describe('uscita senza cancellazione', () => {
  it('conserva le voci già chieste e non rifiuta niente', async () => {
    const asked = Promise.all([water(), weight()]);
    await leave({ wipe: false, endSession: async () => void (await entry()) });
    await asked;
    expect(await left()).toEqual({ entries: 1, ml: 250, weights: 1 });
    await water();
    expect(await left()).toMatchObject({ ml: 500 });
  });
});

describe('avviso delle scritture', () => {
  it('avvisa dopo ogni scrittura riuscita delle schermate, non per letture, errori e catalogo', async () => {
    let written = 0;
    const stop = gate.onWrite(() => {
      written += 1;
    });
    await water();
    expect(written).toBe(1);
    await weight();
    expect(written).toBe(2);
    await left();
    await gate.direct.runAsync('UPDATE meal_slot SET position = position');
    await expect(gate.db.runAsync('UPDATE che_non_esiste SET x = 1')).rejects.toThrow();
    expect(written).toBe(2);
    stop();
    await water();
    expect(written).toBe(2);
  });

  it('una scrittura rifiutata non avvisa', async () => {
    let written = 0;
    gate.onWrite(() => {
      written += 1;
    });
    await gate.closeWhile(async () => {
      await expect(water()).rejects.toThrow(WritesClosedError);
    });
    expect(written).toBe(0);
  });
});
