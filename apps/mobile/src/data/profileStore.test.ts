import { beforeEach, describe, expect, it } from 'vitest';

import { EMPTY_PROFILE } from '@/domain/profile';

import {
  addEntry,
  archivedMealSlots,
  archivedSlotsWithEntries,
  type EntryFood,
  ensureMealSlots,
} from './diaryStore';
import {
  addMealSlot,
  archiveMealSlot,
  deleteMealSlot,
  restoreMealSlot,
  setMealSlotTime,
} from './mealSlotsStore';
import { addPlanItem } from './planStore';
import { exportPersonalData, wipePersonalData } from './account/privacyStore';
import {
  loadSetup,
  type ProfileChoice,
  saveSetup,
  savedProfile,
  type SetupData,
  skipSetup,
} from './profileStore';
import { renameProfile } from './appearanceStore';
import { grantConsent } from './account/consentStore';
import { initDatabase } from './database/schema';
import type { SqlDatabase } from './database/sql';
import { applyRows, withApplying } from './sync/syncApply';
import { readWireRow } from './sync/syncRows';
import { addDayType, ensureDayTypes, renameDayType, setTarget, targetOn } from './targetsStore';
import { openTestDatabase } from './testing/nodeDatabase';
import { markRestored } from './testing/restored';
import { latestWeights, setWeight } from './weightStore';

const USER = '0195f1a2-0000-7000-8000-000000000001';
const OTHER = '0195f1a2-0000-7000-8000-000000000002';
const NOW = new Date(2026, 11, 20, 10, 0);
const TODAY = '2026-12-20';
const TARGET = { kcal: 2770, protein_g: 160, carbs_g: 371, fat_g: 72 };
const CHOICE: ProfileChoice = {
  name: 'Marco',
  goal: 'maintenance',
  sex: 'male',
  birth_year: 2000,
  height_cm: 178,
  activity: '4-5',
};
const RICE: EntryFood = {
  id: 'f-rice',
  name: 'Riso',
  state: 'raw',
  baseUnit: 'g',
  nutrients: [{ code: 'energy_kcal', amountPer100: 360, provenance: 'ciqual', confidence: 1 }],
};

let db: SqlDatabase;

beforeEach(async () => {
  db = openTestDatabase();
  await initDatabase(db);
  await markRestored(db, USER, OTHER);
});

const stored = async (user = USER) =>
  db.getFirstAsync<{ value: string; updated_at: string }>(
    "SELECT value, updated_at FROM user_setting WHERE user_id = ? AND key = 'profile'",
    user,
  );

const putProfile = (value: string, at = NOW.toISOString()) =>
  db.runAsync(
    "INSERT INTO user_setting (user_id, key, value, updated_at) VALUES (?, 'profile', ?, ?)",
    USER,
    value,
    at,
  );

/** Una riga che arriva da un altro telefono con la sincronizzazione. */
const arrive = (table: string, row: Record<string, string | number | null>) =>
  withApplying(db, async (txn) => {
    await applyRows(txn, USER, [{ table, row: { user_id: USER, ...row } }], { now: NOW });
  });

const save = (shown: SetupData, change: Partial<Parameters<typeof saveSetup>[2]> = {}) =>
  saveSetup(
    db,
    USER,
    {
      profile: CHOICE,
      weightKg: null,
      dayTypeId: shown.dayTypes[0]!.id,
      target: TARGET,
      meals: null,
      ...change,
    },
    shown,
    NOW,
  );

const mealNames = async () => (await ensureMealSlots(db, USER, NOW)).map((slot) => slot.name);

describe('profilo salvato (RF-160)', () => {
  it('non c’è finché non si compila o si salta', async () => {
    expect(await savedProfile(db, USER)).toBeNull();
    await save(await loadSetup(db, USER, NOW));
    expect(await savedProfile(db, USER)).toEqual({ ...CHOICE, done_at: NOW.toISOString() });
    expect(await savedProfile(db, OTHER)).toBeNull();
  });

  it('un JSON illeggibile vale come assente, e salvare lo sostituisce', async () => {
    await putProfile('boh');
    expect(await savedProfile(db, USER)).toBeNull();
    await save(await loadSetup(db, USER, NOW));
    expect((await savedProfile(db, USER))?.goal).toBe('maintenance');
  });

  it('i campi di una versione più nuova restano', async () => {
    await putProfile('{"done_at":"x","target_kg":75}');
    await save(await loadSetup(db, USER, NOW));
    expect(JSON.parse((await stored())!.value)).toMatchObject({ target_kg: 75, name: 'Marco' });
  });

  it('va in coda per la sincronizzazione, sta nell’export e sparisce con la pulizia', async () => {
    await save(await loadSetup(db, USER, NOW));
    const queued = await db.getAllAsync(
      "SELECT row_key FROM sync_outbox WHERE user_id = ? AND table_name = 'user_setting'",
      USER,
    );
    expect(queued).toEqual([{ row_key: '["profile"]' }]);
    const row = await readWireRow(db, USER, 'user_setting', '["profile"]');
    expect(JSON.parse(String(row?.value))).toMatchObject({ birth_year: 2000, height_cm: 178 });

    const { tables } = await exportPersonalData(db, USER, NOW);
    expect(tables.user_setting).toMatchObject([{ key: 'profile', value: row?.value }]);

    await wipePersonalData(db, USER);
    expect(await stored()).toBeNull();
  });

  it('quello di un altro telefono arriva con la sincronizzazione', async () => {
    await arrive('user_setting', {
      key: 'profile',
      value: JSON.stringify({ goal: 'cut', done_at: 'x' }),
      updated_at: NOW.toISOString(),
    });
    expect(await savedProfile(db, USER)).toEqual({ ...EMPTY_PROFILE, goal: 'cut', done_at: 'x' });
  });
});

describe('skipSetup', () => {
  it('scrive solo quando si è saltato', async () => {
    await skipSetup(db, USER, NOW);
    expect(JSON.parse((await stored())!.value)).toEqual({ done_at: NOW.toISOString() });
    expect(await latestWeights(db, USER, 5)).toEqual([]);
  });

  it('non tocca un profilo che c’è già', async () => {
    await save(await loadSetup(db, USER, NOW));
    const before = await stored();
    await skipSetup(db, USER, new Date(NOW.getTime() + 60_000));
    expect(await stored()).toEqual(before);
  });

  it('un profilo illeggibile lo sostituisce, o il questionario tornerebbe ogni volta', async () => {
    await putProfile('boh');
    await skipSetup(db, USER, NOW);
    expect((await savedProfile(db, USER))?.done_at).toBe(NOW.toISOString());
    expect((await stored())?.updated_at).toBe(NOW.toISOString());
  });

  it('perde contro un profilo vero di un altro telefono, anche compilato prima', async () => {
    await skipSetup(db, USER, NOW);
    await arrive('user_setting', {
      key: 'profile',
      value: JSON.stringify({ ...CHOICE, done_at: 'ieri' }),
      updated_at: '2026-12-19T08:00:00.000Z',
    });
    expect((await savedProfile(db, USER))?.goal).toBe('maintenance');
  });

  // Due telefoni: qui il nome, scritto prima del ripristino, poi "Salta"; sull'altro un
  // questionario completo, più vecchio, inviato dopo. Le sue misure non si perdono.
  it('con il solo nome perde ancora contro un questionario vero arrivato dopo', async () => {
    await db.runAsync('DELETE FROM sync_state');
    await grantConsent(db, USER, NOW, null);
    await renameProfile(db, USER, 'Marco', NOW);
    await markRestored(db, USER);
    await skipSetup(db, USER, NOW);
    expect(await savedProfile(db, USER)).toMatchObject({
      name: 'Marco',
      done_at: NOW.toISOString(),
    });
    await arrive('user_setting', {
      key: 'profile',
      value: JSON.stringify({ ...CHOICE, done_at: 'ieri' }),
      updated_at: '2026-12-19T08:00:00.000Z',
    });
    expect(await savedProfile(db, USER)).toEqual({ ...CHOICE, done_at: 'ieri' });
  });

  // A parità di istante e di telefono il server risponde `stale` e rimanda la sua riga: senza un
  // istante appena più nuovo il salto sparirebbe, e il questionario tornerebbe.
  it('con il nome già inviato avanza di un soffio, così il server lo accetta', async () => {
    await grantConsent(db, USER, NOW, null);
    await renameProfile(db, USER, 'Marco', NOW);
    await skipSetup(db, USER, new Date(NOW.getTime() + 60_000));
    expect((await stored())?.updated_at).toBe(new Date(NOW.getTime() + 1).toISOString());
  });

  it('il profilo compilato dopo sostituisce il salto', async () => {
    await skipSetup(db, USER, NOW);
    await save(await loadSetup(db, USER, NOW));
    expect((await stored())?.updated_at).toBe(NOW.toISOString());
  });
});

describe('loadSetup', () => {
  it('un account vuoto: il tipo predefinito senza target, i pasti da scegliere', async () => {
    const data = await loadSetup(db, USER, NOW);
    expect(data).toMatchObject({
      profile: null,
      weight: null,
      dayTypes: [{ name: 'Ogni giorno', target: { kcal: null } }],
      mealsFree: true,
    });
  });

  it('il peso è quello degli ultimi 14 giorni, non uno più vecchio', async () => {
    await setWeight(db, USER, '2026-12-06', 83, NOW);
    expect((await loadSetup(db, USER, NOW)).weight).toBeNull();
    await setWeight(db, USER, '2026-12-07', 82.4, NOW);
    expect((await loadSetup(db, USER, NOW)).weight).toEqual({ date: '2026-12-07', kg: 82.4 });
  });

  it('dà il target in vigore di ogni tipo', async () => {
    const [first] = await ensureDayTypes(db, USER, NOW);
    await addDayType(db, USER, 'Riposo', NOW);
    await setTarget(db, USER, first!.id, '2026-12-01', TARGET, NOW);
    expect((await loadSetup(db, USER, NOW)).dayTypes).toMatchObject([
      { id: first!.id, target: TARGET },
      { name: 'Riposo', target: { kcal: null, protein_g: null } },
    ]);
  });

  it('prima del ripristino non crea niente', async () => {
    const user = '0195f1a2-0000-7000-8000-000000000003';
    expect(await loadSetup(db, user, NOW)).toMatchObject({ dayTypes: [], mealsFree: false });
  });

  describe('i pasti si scelgono solo se sono i predefiniti, mai usati', () => {
    const mealsFree = async () => (await loadSetup(db, USER, NOW)).mealsFree;

    it('non con una voce di diario', async () => {
      const slots = await ensureMealSlots(db, USER, NOW);
      await addEntry(db, {
        userId: USER,
        date: '2026-12-01',
        mealSlotId: slots[1]!.id,
        food: RICE,
        quantity: 80,
        now: NOW,
      });
      expect(await mealsFree()).toBe(false);
    });

    it('non con una voce del piano', async () => {
      const slots = await ensureMealSlots(db, USER, NOW);
      const [type] = await ensureDayTypes(db, USER, NOW);
      await addPlanItem(db, {
        userId: USER,
        dayTypeId: type!.id,
        mealSlotId: slots[0]!.id,
        food: RICE,
        quantity: 80,
        now: NOW,
      });
      expect(await mealsFree()).toBe(false);
    });

    it('non se l’utente li ha cambiati', async () => {
      const slots = await ensureMealSlots(db, USER, NOW);
      await setMealSlotTime(db, USER, slots[0]!.id, '08:00', NOW);
      expect(await mealsFree()).toBe(false);
      await setMealSlotTime(db, USER, slots[0]!.id, '07:30', NOW);
      expect(await mealsFree()).toBe(true);
      const extra = await addMealSlot(db, USER, 'Post allenamento', null, NOW);
      expect(await mealsFree()).toBe(false);
      await archiveMealSlot(db, USER, extra.id, NOW);
      expect(await mealsFree()).toBe(false);
      await deleteMealSlot(db, USER, extra.id, NOW);
      await deleteMealSlot(db, USER, slots[1]!.id, NOW);
      expect(await mealsFree()).toBe(false);
    });
  });
});

describe('saveSetup', () => {
  it('imposta il target da oggi e segna il peso come pesata di oggi', async () => {
    const shown = await loadSetup(db, USER, NOW);
    expect(await save(shown, { weightKg: 80.5 })).toBe('saved');
    const typeId = shown.dayTypes[0]!.id;
    expect(await targetOn(db, USER, typeId, TODAY)).toMatchObject({ ...TARGET, validFrom: TODAY });
    expect(await targetOn(db, USER, typeId, '2026-12-19')).toBeUndefined();
    expect(await latestWeights(db, USER, 5)).toEqual([{ date: TODAY, kg: 80.5 }]);
  });

  it('senza un peso nuovo non scrive nessuna pesata', async () => {
    await setWeight(db, USER, '2026-12-18', 80, NOW);
    await save(await loadSetup(db, USER, NOW));
    expect(await latestWeights(db, USER, 5)).toEqual([{ date: '2026-12-18', kg: 80 }]);
  });

  it('tocca solo il tipo di giornata scelto', async () => {
    const [first] = await ensureDayTypes(db, USER, NOW);
    const rest = await addDayType(db, USER, 'Riposo', NOW);
    await save(await loadSetup(db, USER, NOW), { dayTypeId: rest.id });
    expect(await targetOn(db, USER, first!.id, TODAY)).toBeUndefined();
    expect(await targetOn(db, USER, rest.id, TODAY)).toMatchObject(TARGET);
  });

  it('un target uguale a quello in vigore non aggiunge una riga alla storia', async () => {
    const [type] = await ensureDayTypes(db, USER, NOW);
    await setTarget(db, USER, type!.id, '2026-12-01', TARGET, NOW);
    await save(await loadSetup(db, USER, NOW));
    expect((await targetOn(db, USER, type!.id, TODAY))?.validFrom).toBe('2026-12-01');
  });

  it.each([
    [3, ['Colazione', 'Pranzo', 'Cena']],
    [4, ['Colazione', 'Pranzo', 'Merenda', 'Cena']],
    [5, ['Colazione', 'Spuntino', 'Pranzo', 'Merenda', 'Cena']],
    [6, ['Colazione', 'Spuntino', 'Pranzo', 'Merenda', 'Cena', 'Spuntino serale']],
  ] as const)('%i pasti al giorno', async (meals, names) => {
    expect(await save(await loadSetup(db, USER, NOW), { meals })).toBe('saved');
    expect(await mealNames()).toEqual(names);
  });

  it('i pasti in meno si archiviano: si possono ripristinare', async () => {
    await save(await loadSetup(db, USER, NOW), { meals: 3 });
    const archived = await archivedMealSlots(db, USER);
    expect(archived.map((slot) => slot.name)).toEqual(['Spuntino', 'Merenda']);
    await restoreMealSlot(db, USER, archived[0]!.id, NOW);
    expect(await mealNames()).toEqual(['Colazione', 'Spuntino', 'Pranzo', 'Cena']);
  });

  it('una voce arrivata dopo in un pasto archiviato resta visibile nel suo giorno', async () => {
    await save(await loadSetup(db, USER, NOW), { meals: 4 });
    const [snack] = await archivedMealSlots(db, USER);
    await arrive('diary_entry', {
      id: 'e-ieri',
      date: '2026-12-19',
      meal_slot_id: snack!.id,
      food_id: 'f-rice',
      food_name: 'Riso',
      food_state: 'raw',
      quantity: 80,
      unit: 'g',
      nutrients_snapshot: '{"energy_kcal":{"amount":288,"provenance":"ciqual","confidence":1}}',
      created_at: NOW.toISOString(),
      updated_at: NOW.toISOString(),
      deleted_at: null,
      plan_item_id: null,
    });
    expect(await archivedSlotsWithEntries(db, USER, '2026-12-19')).toMatchObject([
      { name: 'Spuntino' },
    ]);
  });

  it('il sesto pasto è alle 22:00', async () => {
    await save(await loadSetup(db, USER, NOW), { meals: 6 });
    expect((await ensureMealSlots(db, USER, NOW)).at(-1)?.expectedTime).toBe('22:00');
  });

  it('i pasti usati o cambiati nel frattempo restano come sono', async () => {
    const shown = await loadSetup(db, USER, NOW);
    const slots = await ensureMealSlots(db, USER, NOW);
    await setMealSlotTime(db, USER, slots[1]!.id, '11:00', NOW);
    expect(await save(shown, { meals: 3 })).toBe('saved');
    expect(await mealNames()).toHaveLength(5);
  });

  describe('se intanto arrivano dati da un altro telefono non scrive niente', () => {
    const untouched = async (shown: SetupData) => {
      const profile = (await stored())?.value;
      expect(await save(shown, { weightKg: 80, meals: 3 })).toBe('changed');
      expect((await stored())?.value).toBe(profile);
      expect(await mealNames()).toHaveLength(5);
    };

    it('il profilo', async () => {
      const shown = await loadSetup(db, USER, NOW);
      await arrive('user_setting', {
        key: 'profile',
        value: JSON.stringify({ goal: 'cut', done_at: 'x' }),
        updated_at: NOW.toISOString(),
      });
      await untouched(shown);
      expect(await latestWeights(db, USER, 5)).toEqual([]);
    });

    it('un target', async () => {
      const shown = await loadSetup(db, USER, NOW);
      const typeId = shown.dayTypes[0]!.id;
      await setTarget(db, USER, typeId, TODAY, { ...TARGET, kcal: 3000 }, NOW);
      await untouched(shown);
      expect((await targetOn(db, USER, typeId, TODAY))?.kcal).toBe(3000);
    });

    it('la pesata di oggi', async () => {
      const shown = await loadSetup(db, USER, NOW);
      await setWeight(db, USER, TODAY, 81, NOW);
      await untouched(shown);
      expect(await latestWeights(db, USER, 5)).toEqual([{ date: TODAY, kg: 81 }]);
    });

    it('e con i dati riletti, se l’utente conferma, scrive', async () => {
      const shown = await loadSetup(db, USER, NOW);
      await setTarget(db, USER, shown.dayTypes[0]!.id, TODAY, { ...TARGET, kcal: 3000 }, NOW);
      expect(await save(shown)).toBe('changed');
      expect(await save(await loadSetup(db, USER, NOW))).toBe('saved');
      expect((await targetOn(db, USER, shown.dayTypes[0]!.id, TODAY))?.kcal).toBe(2770);
    });
  });

  describe('conta il contenuto, non gli id', () => {
    /** Il primo ripristino unisce per nome: lo stesso tipo prende l'id del server. */
    const swapType = async (id: string, name: string) => {
      const [type] = await ensureDayTypes(db, USER, NOW);
      await db.runAsync('UPDATE day_type SET id = ?, name = ? WHERE id = ?', id, name, type!.id);
    };

    it('un tipo di giornata con un altro id è lo stesso se ha lo stesso nome', async () => {
      const shown = await loadSetup(db, USER, NOW);
      await swapType('srv-type', 'ogni giorno ');
      expect(await save(shown)).toBe('saved');
      expect(await targetOn(db, USER, 'srv-type', TODAY)).toMatchObject(TARGET);
    });

    it('un tipo che non c’è più, nemmeno per nome, non si sostituisce di nascosto', async () => {
      const shown = await loadSetup(db, USER, NOW);
      await swapType('srv-type', 'Allenamento');
      expect(await save(shown)).toBe('changed');
      expect(await stored()).toBeNull();
    });

    it('un tipo rinominato o aggiunto senza target non ferma niente', async () => {
      const shown = await loadSetup(db, USER, NOW);
      const typeId = shown.dayTypes[0]!.id;
      await renameDayType(db, USER, typeId, 'Allenamento', NOW);
      await addDayType(db, USER, 'Riposo', NOW);
      expect(await save(shown)).toBe('saved');
      expect(await targetOn(db, USER, typeId, TODAY)).toMatchObject(TARGET);
    });

    it('il target di un altro tipo, arrivato intanto, sì', async () => {
      const shown = await loadSetup(db, USER, NOW);
      const rest = await addDayType(db, USER, 'Riposo', NOW);
      await setTarget(db, USER, rest.id, TODAY, TARGET, NOW);
      expect(await save(shown)).toBe('changed');
    });

    it('un questionario saltato altrove non porta niente da difendere', async () => {
      const shown = await loadSetup(db, USER, NOW);
      await arrive('user_setting', {
        key: 'profile',
        value: '{"done_at":"2026-12-20T08:00:00.000Z"}',
        updated_at: NOW.toISOString(),
      });
      expect(await save(shown)).toBe('saved');
    });
  });

  describe('solo le misure, senza toccare i target', () => {
    it('salva profilo e pesata, non i target né i pasti', async () => {
      const [type] = await ensureDayTypes(db, USER, NOW);
      await setTarget(db, USER, type!.id, TODAY, { ...TARGET, kcal: 2500 }, NOW);
      const shown = await loadSetup(db, USER, NOW);
      expect(await save(shown, { target: null, weightKg: 79.5, meals: null })).toBe('saved');
      expect(await savedProfile(db, USER)).toMatchObject({ name: 'Marco', height_cm: 178 });
      expect(await latestWeights(db, USER, 5)).toEqual([{ date: TODAY, kg: 79.5 }]);
      expect((await targetOn(db, USER, type!.id, TODAY))?.kcal).toBe(2500);
      expect(await mealNames()).toHaveLength(5);
    });

    it('un target cambiato intanto non le ferma, un profilo arrivato sì', async () => {
      const shown = await loadSetup(db, USER, NOW);
      await setTarget(db, USER, shown.dayTypes[0]!.id, TODAY, TARGET, NOW);
      expect(await save(shown, { target: null })).toBe('saved');
      expect(await save(shown, { target: null, profile: { ...CHOICE, name: 'Anna' } })).toBe(
        'changed',
      );
      expect((await savedProfile(db, USER))?.name).toBe('Marco');
    });
  });

  it('un errore a metà non lascia niente di scritto', async () => {
    const shown = await loadSetup(db, USER, NOW);
    await db.execAsync(
      "CREATE TRIGGER boom BEFORE INSERT ON day_type_target BEGIN SELECT RAISE(ABORT, 'boom'); END",
    );
    await expect(save(shown, { weightKg: 80, meals: 3 })).rejects.toThrow('boom');
    expect(await stored()).toBeNull();
    expect(await latestWeights(db, USER, 5)).toEqual([]);
    expect(await mealNames()).toHaveLength(5);
  });
});
