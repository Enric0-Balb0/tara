import { beforeEach, describe, expect, it } from 'vitest';

import { type DayTypeValues, NO_TARGET } from '@/domain/dayTypeForm';

import { initDatabase } from './schema';
import type { SqlDatabase } from './sql';
import {
  addDayType,
  dayTypeFor,
  keepDayType,
  deleteDayType,
  ensureDayTypes,
  renameDayType,
  saveDayType,
  setDayType,
  setTarget,
  targetOn,
} from './targetsStore';
import { legacyDayTypes, trainingAndRest } from './testing/dayTypes';
import { openTestDatabase } from './testing/nodeDatabase';
import { pullAfterRead } from './testing/pullAfterRead';
import { markRestored } from './testing/restored';
import { setWaterTarget, waterTarget } from './waterStore';

const USER = '0195f1a2-0000-7000-8000-000000000001';
const OTHER = '0195f1a2-0000-7000-8000-000000000002';
const NOW = new Date('2026-11-21T12:30:00.000Z');
const later = (minutes: number) => new Date(NOW.getTime() + minutes * 60_000);
const FULL = { kcal: 2800, protein_g: 240, carbs_g: 300, fat_g: 70 };

let db: SqlDatabase;

beforeEach(async () => {
  db = openTestDatabase();
  await initDatabase(db);
  await markRestored(db, USER, OTHER);
});

async function typeNamed(name: string, user = USER) {
  const types = await trainingAndRest(db, user, NOW);
  const found = types.find((t) => t.name === name);
  if (!found) throw new Error(`manca ${name}`);
  return found;
}

describe('tipi di giornata', () => {
  it('la prima volta crea un solo tipo, "Ogni giorno", poi non lo duplica', async () => {
    const first = await ensureDayTypes(db, USER, NOW);
    expect(first.map((t) => [t.name, t.position])).toEqual([['Ogni giorno', 0]]);
    const again = await ensureDayTypes(db, USER, later(1));
    expect(again.map((t) => t.id)).toEqual(first.map((t) => t.id));
  });

  it('chi ha già Allenamento e Riposo li tiene come sono', async () => {
    const [allenamento, riposo] = await legacyDayTypes(db, USER, NOW);
    expect(await ensureDayTypes(db, USER, later(1))).toEqual([
      { id: allenamento?.id, name: 'Allenamento', position: 0 },
      { id: riposo?.id, name: 'Riposo', position: 1 },
    ]);
  });

  it('si aggiungono in fondo, si rinominano e si eliminano', async () => {
    await trainingAndRest(db, USER, NOW);
    const high = await addDayType(db, USER, 'High', later(1));
    expect(high.position).toBe(2);
    await renameDayType(db, USER, high.id, 'Ricarica', later(2));
    await deleteDayType(db, USER, (await typeNamed('Riposo')).id, later(3));
    const types = await ensureDayTypes(db, USER, later(4));
    expect(types.map((t) => t.name)).toEqual(['Allenamento', 'Ricarica']);
  });

  it("l'ultimo tipo non si elimina: una giornata ha sempre un tipo", async () => {
    await trainingAndRest(db, USER, NOW);
    await deleteDayType(db, USER, (await typeNamed('Riposo')).id, later(1));
    await expect(
      deleteDayType(db, USER, (await typeNamed('Allenamento')).id, later(2)),
    ).rejects.toThrow('ultimo tipo');
  });

  it('un altro utente non tocca i miei tipi', async () => {
    const riposo = await typeNamed('Riposo');
    await renameDayType(db, OTHER, riposo.id, 'Rubato', later(1));
    await deleteDayType(db, OTHER, riposo.id, later(2)).catch(() => undefined);
    expect((await ensureDayTypes(db, USER, later(3))).map((t) => t.name)).toEqual([
      'Allenamento',
      'Riposo',
    ]);
  });
});

describe('tipo assegnato a un giorno (RF-51)', () => {
  it('senza assegnazione vale il primo tipo; poi quello scelto', async () => {
    const allenamento = await typeNamed('Allenamento');
    const riposo = await typeNamed('Riposo');
    expect(await dayTypeFor(db, USER, '2026-11-21')).toBe(allenamento.id);
    await setDayType(db, USER, '2026-11-21', riposo.id, NOW);
    expect(await dayTypeFor(db, USER, '2026-11-21')).toBe(riposo.id);
    await setDayType(db, USER, '2026-11-21', allenamento.id, later(1));
    expect(await dayTypeFor(db, USER, '2026-11-21')).toBe(allenamento.id);
    expect(await dayTypeFor(db, USER, '2026-11-22')).toBe(allenamento.id);
  });

  it('keepDayType fissa il tipo del giorno: eliminare il primo tipo non riscrive il passato', async () => {
    const allenamento = await typeNamed('Allenamento');
    await keepDayType(db, USER, '2026-11-10', NOW);
    await addDayType(db, USER, 'High', later(1));
    await deleteDayType(db, USER, allenamento.id, later(2));
    // Allenamento non c'è più, quindi il giorno passa a un altro tipo: ma solo perché il suo
    // tipo è stato eliminato. Un giorno fissato a un tipo che resta non cambia.
    const riposo = await typeNamed('Riposo');
    await setDayType(db, USER, '2026-11-11', riposo.id, later(3));
    await keepDayType(db, USER, '2026-11-11', later(4));
    await deleteDayType(db, USER, (await typeNamed('High')).id, later(5));
    expect(await dayTypeFor(db, USER, '2026-11-11')).toBe(riposo.id);
  });

  it('keepDayType non tocca un giorno già assegnato', async () => {
    const riposo = await typeNamed('Riposo');
    await setDayType(db, USER, '2026-11-21', riposo.id, NOW);
    await keepDayType(db, USER, '2026-11-21', later(1));
    expect(await dayTypeFor(db, USER, '2026-11-21')).toBe(riposo.id);
  });

  it('un giorno non si assegna al tipo di un altro utente', async () => {
    const theirs = await typeNamed('Riposo', OTHER);
    await trainingAndRest(db, USER, NOW);
    await setDayType(db, USER, '2026-11-21', theirs.id, NOW);
    expect(await dayTypeFor(db, USER, '2026-11-21')).not.toBe(theirs.id);
  });

  it('un giorno assegnato a un tipo eliminato torna al primo tipo', async () => {
    const riposo = await typeNamed('Riposo');
    await setDayType(db, USER, '2026-11-21', riposo.id, NOW);
    await deleteDayType(db, USER, riposo.id, later(1));
    expect(await dayTypeFor(db, USER, '2026-11-21')).toBe((await typeNamed('Allenamento')).id);
  });
});

describe('target con storico (RF-50, RF-53)', () => {
  it('un target vale dal suo giorno in poi e non cambia i giorni prima', async () => {
    const allenamento = await typeNamed('Allenamento');
    await setTarget(db, USER, allenamento.id, '2026-11-01', { ...FULL, kcal: 2600 }, NOW);
    await setTarget(db, USER, allenamento.id, '2026-11-21', FULL, later(1));
    expect((await targetOn(db, USER, allenamento.id, '2026-11-20'))?.kcal).toBe(2600);
    expect(await targetOn(db, USER, allenamento.id, '2026-11-21')).toMatchObject(FULL);
    expect(await targetOn(db, USER, allenamento.id, '2026-10-31')).toBeUndefined();
  });

  it('cambiare il target lo stesso giorno lo corregge invece di aggiungerne un altro', async () => {
    const allenamento = await typeNamed('Allenamento');
    await setTarget(db, USER, allenamento.id, '2026-11-21', FULL, NOW);
    await setTarget(db, USER, allenamento.id, '2026-11-21', { ...FULL, kcal: 2900 }, later(1));
    const rows = await db.getAllAsync('SELECT id FROM day_type_target WHERE deleted_at IS NULL');
    expect(rows).toHaveLength(1);
    expect((await targetOn(db, USER, allenamento.id, '2026-11-21'))?.kcal).toBe(2900);
  });

  it('i valori vuoti restano vuoti, non zero', async () => {
    const riposo = await typeNamed('Riposo');
    await setTarget(
      db,
      USER,
      riposo.id,
      '2026-11-21',
      { kcal: 2200, protein_g: 220, carbs_g: null, fat_g: null },
      NOW,
    );
    expect(await targetOn(db, USER, riposo.id, '2026-11-21')).toMatchObject({
      kcal: 2200,
      carbs_g: null,
      fat_g: null,
    });
  });

  it('non si scrive un target sul tipo di un altro utente', async () => {
    const theirs = await typeNamed('Allenamento', OTHER);
    await setTarget(db, USER, theirs.id, '2026-11-21', FULL, NOW);
    const rows = await db.getAllAsync('SELECT id FROM day_type_target');
    expect(rows).toEqual([]);
  });

  it('i target di un altro utente non si vedono', async () => {
    const allenamento = await typeNamed('Allenamento');
    await setTarget(db, USER, allenamento.id, '2026-11-21', FULL, NOW);
    expect(await targetOn(db, OTHER, allenamento.id, '2026-11-21')).toBeUndefined();
  });
});

describe('saveDayType: la scheda del Piano', () => {
  const TODAY = '2026-11-21';
  const values = (change: Partial<DayTypeValues> = {}): DayTypeValues => ({
    name: 'Ogni giorno',
    target: FULL,
    waterMl: 3000,
    ...change,
  });
  const targets = () =>
    db.getAllAsync<{ valid_from: string; kcal: number | null }>(
      'SELECT valid_from, kcal FROM day_type_target ORDER BY valid_from',
    );

  async function only() {
    return (await ensureDayTypes(db, USER, NOW))[0]!;
  }

  /** Ciò che la scheda mostra: i valori salvati adesso. */
  async function shown(id: string): Promise<DayTypeValues> {
    const type = (await ensureDayTypes(db, USER, NOW)).find((found) => found.id === id);
    return {
      name: type?.name ?? '',
      target: (await targetOn(db, USER, id, TODAY)) ?? NO_TARGET,
      waterMl: await waterTarget(db, USER, id),
    };
  }

  /** Salva ciò che è scritto nella scheda, che mostra i valori di adesso. */
  const save = async (id: string, written: DayTypeValues, now: Date) =>
    saveDayType(db, USER, id, written, await shown(id), now);

  it('salva nome, target e acqua insieme', async () => {
    const type = await only();
    expect(await save(type.id, values({ name: 'Cut' }), NOW)).toBe(true);
    expect((await only()).name).toBe('Cut');
    expect(await targetOn(db, USER, type.id, TODAY)).toMatchObject({ ...FULL, validFrom: TODAY });
    expect(await waterTarget(db, USER, type.id)).toBe(3000);
  });

  it('un target cambiato vale da oggi: i giorni passati tengono il loro (RF-53)', async () => {
    const type = await only();
    await setTarget(db, USER, type.id, '2026-11-01', { ...FULL, kcal: 2600 }, NOW);
    await save(type.id, values(), NOW);
    expect((await targetOn(db, USER, type.id, '2026-11-20'))?.kcal).toBe(2600);
    expect((await targetOn(db, USER, type.id, TODAY))?.kcal).toBe(2800);
  });

  it('scrive solo ciò che cambia: un nome o dell’acqua nuovi non aggiungono un target', async () => {
    const type = await only();
    await setTarget(db, USER, type.id, '2026-11-01', FULL, NOW);
    await save(type.id, values({ name: 'Cut', waterMl: 2500 }), later(1));
    expect(await targets()).toEqual([{ valid_from: '2026-11-01', kcal: 2800 }]);
    // Niente target e niente acqua da salvare: nessuna riga vuota.
    const extra = await addDayType(db, USER, 'Riposo', later(2));
    await save(extra.id, { name: 'Riposo', target: NO_TARGET, waterMl: null }, later(3));
    expect(await targets()).toHaveLength(1);
  });

  it('un campo svuotato toglie il target da oggi, e l’acqua', async () => {
    const type = await only();
    await setTarget(db, USER, type.id, '2026-11-01', FULL, NOW);
    await setWaterTarget(db, USER, type.id, 3000, NOW);
    const cleared = values({ target: { ...FULL, kcal: null }, waterMl: null });
    await save(type.id, cleared, later(1));
    expect(await targetOn(db, USER, type.id, TODAY)).toMatchObject({ kcal: null, protein_g: 240 });
    expect((await targetOn(db, USER, type.id, '2026-11-20'))?.kcal).toBe(2800);
    expect(await waterTarget(db, USER, type.id)).toBeNull();
  });

  it('tutto o niente: un valore rifiutato non lascia il nome cambiato', async () => {
    const type = await only();
    const wrong = values({ name: 'Cut', target: { ...FULL, kcal: -1 } });
    await expect(save(type.id, wrong, NOW)).rejects.toThrow(
      /day_type_target_values_non_negative/,
    );
    expect((await only()).name).toBe('Ogni giorno');
    expect(await waterTarget(db, USER, type.id)).toBeNull();
  });

  it('un tipo che non c’è più, o di un altro, non si salva e lo dice', async () => {
    const type = await only();
    const seen = await shown(type.id);
    expect(await saveDayType(db, OTHER, type.id, values(), seen, NOW)).toBe(false);
    const extra = await addDayType(db, USER, 'Riposo', NOW);
    await deleteDayType(db, USER, extra.id, NOW);
    expect(await save(extra.id, values(), NOW)).toBe(false);
    expect(await targets()).toEqual([]);
  });

  it('non riscrive ciò che un altro telefono ha cambiato con la scheda aperta', async () => {
    const type = await only();
    await setTarget(db, USER, type.id, '2026-11-01', FULL, NOW);
    await setWaterTarget(db, USER, type.id, 3000, NOW);
    const seen = await shown(type.id);
    // Arriva dalla sincronizzazione, e la scheda mostra ancora i valori di prima.
    await setTarget(db, USER, type.id, TODAY, { ...FULL, kcal: 3000, fat_g: 80 }, later(1));
    await setWaterTarget(db, USER, type.id, 3500, later(1));

    await saveDayType(db, USER, type.id, { ...seen, name: 'Cut' }, seen, later(2));
    expect((await only()).name).toBe('Cut');
    expect(await targetOn(db, USER, type.id, TODAY)).toMatchObject({ kcal: 3000, fat_g: 80 });
    expect(await waterTarget(db, USER, type.id)).toBe(3500);

    // Un campo cambiato si salva, gli altri restano quelli arrivati.
    const target = { ...seen.target, protein_g: 200 };
    await saveDayType(db, USER, type.id, { ...seen, target }, seen, later(3));
    expect(await targetOn(db, USER, type.id, TODAY)).toMatchObject({
      kcal: 3000,
      protein_g: 200,
      fat_g: 80,
    });
    expect((await only()).name).toBe('Cut');
  });
});

describe('vincoli del database', () => {
  it('rifiuta un target negativo', async () => {
    const allenamento = await typeNamed('Allenamento');
    await expect(
      db.runAsync(
        `INSERT INTO day_type_target (id, user_id, day_type_id, valid_from, kcal, updated_at)
         VALUES ('t1', ?, ?, '2026-11-21', -1, ?)`,
        USER,
        allenamento.id,
        NOW.toISOString(),
      ),
    ).rejects.toThrow(/day_type_target_values_non_negative/);
  });

  it('rifiuta una data di inizio che non è AAAA-MM-GG', async () => {
    const allenamento = await typeNamed('Allenamento');
    await expect(setTarget(db, USER, allenamento.id, '21/11/2026', FULL, NOW)).rejects.toThrow(
      /day_type_target_valid_from_valid/,
    );
  });

  it('un tipo ha un solo target per giorno', async () => {
    const allenamento = await typeNamed('Allenamento');
    await setTarget(db, USER, allenamento.id, '2026-11-21', FULL, NOW);
    await expect(
      db.runAsync(
        `INSERT INTO day_type_target (id, user_id, day_type_id, valid_from, kcal, updated_at)
         VALUES ('doppio', ?, ?, '2026-11-21', 1, ?)`,
        USER,
        allenamento.id,
        NOW.toISOString(),
      ),
    ).rejects.toThrow(/day_type_target\.day_type_id, day_type_target\.valid_from|UNIQUE/);
  });

  it('un giorno ha un solo tipo', async () => {
    const allenamento = await typeNamed('Allenamento');
    await setDayType(db, USER, '2026-11-21', allenamento.id, NOW);
    await expect(
      db.runAsync(
        `INSERT INTO day_plan (id, user_id, date, day_type_id, updated_at)
         VALUES ('doppio', ?, '2026-11-21', ?, ?)`,
        USER,
        allenamento.id,
        NOW.toISOString(),
      ),
    ).rejects.toThrow(/day_plan\.user_id, day_plan\.date|UNIQUE/);
  });

  it("il database rifiuta di eliminare l'ultimo tipo, anche senza passare dallo store", async () => {
    const [allenamento, riposo] = await trainingAndRest(db, USER, NOW);
    await db.runAsync('UPDATE day_type SET deleted_at = ? WHERE id = ?', 'x', riposo?.id ?? '');
    await expect(
      db.runAsync('UPDATE day_type SET deleted_at = ? WHERE id = ?', 'x', allenamento?.id ?? ''),
    ).rejects.toThrow(/day_type_last_one/);
  });

  it('rifiuta un tipo di giornata senza nome', async () => {
    await expect(
      db.runAsync(
        "INSERT INTO day_type (id, user_id, name, position, updated_at) VALUES ('d1', ?, ' ', 0, ?)",
        USER,
        NOW.toISOString(),
      ),
    ).rejects.toThrow(/day_type_name_not_blank/);
  });

  it('rifiuta una data che non è AAAA-MM-GG', async () => {
    const allenamento = await typeNamed('Allenamento');
    await expect(setDayType(db, USER, '21/11/2026', allenamento.id, NOW)).rejects.toThrow(
      /day_plan_date_valid/,
    );
  });
});

describe('un pull arriva tra la lettura e la scrittura', () => {
  const DAY = '2026-11-21';
  const EARLIER = later(-10).toISOString();

  /** Il giorno assegnato sull'altro telefono, un po' prima di adesso. */
  const dayFromServer = (dayTypeId: string) => ({
    table: 'day_plan',
    row: {
      id: '0195f1a2-0000-7000-8000-0000000000aa',
      user_id: USER,
      date: DAY,
      day_type_id: dayTypeId,
      updated_at: EARLIER,
      deleted_at: null,
    },
  });
  const liveDays = () =>
    db.getAllAsync('SELECT id FROM day_plan WHERE user_id = ? AND deleted_at IS NULL', USER);

  it('setDayType: vale la scelta fatta adesso, su una riga sola', async () => {
    const [allenamento, riposo] = [await typeNamed('Allenamento'), await typeNamed('Riposo')];
    const race = pullAfterRead(db, {
      read: 'FROM day_plan',
      userId: USER,
      rows: [dayFromServer(allenamento.id)],
      now: NOW,
    });
    await setDayType(race.db, USER, DAY, riposo.id, NOW);
    await race.pulled;
    expect(await dayTypeFor(db, USER, DAY)).toBe(riposo.id);
    expect(await liveDays()).toHaveLength(1);
  });

  it("keepDayType: resta il tipo scelto sull'altro telefono", async () => {
    const riposo = await typeNamed('Riposo');
    const race = pullAfterRead(db, {
      read: 'FROM day_plan',
      userId: USER,
      rows: [dayFromServer(riposo.id)],
      now: NOW,
    });
    await keepDayType(race.db, USER, DAY, NOW);
    await race.pulled;
    expect(await dayTypeFor(db, USER, DAY)).toBe(riposo.id);
    expect(await liveDays()).toHaveLength(1);
  });

  it('keepDayType: non fallisce nemmeno se il pull arriva appena prima di scrivere', async () => {
    const riposo = await typeNamed('Riposo');
    const race = pullAfterRead(db, {
      read: 'FROM day_plan',
      nth: 2,
      userId: USER,
      rows: [dayFromServer(riposo.id)],
      now: NOW,
    });
    await keepDayType(race.db, USER, DAY, NOW);
    await race.pulled;
    expect(await liveDays()).toHaveLength(1);
  });

  it.each(['day_type_target', 'day_type_water'])(
    'saveDayType scrive in una transazione: il pull di %s aspetta',
    async (table) => {
      const allenamento = await typeNamed('Allenamento');
      const row = {
        id: '0195f1a2-0000-7000-8000-0000000000bb',
        user_id: USER,
        day_type_id: allenamento.id,
        updated_at: EARLIER,
        deleted_at: null,
        ...(table === 'day_type_water' ? { ml: 1000 } : { ...FULL, kcal: 1000, valid_from: DAY }),
      };
      const race = pullAfterRead(db, {
        read: 'FROM day_type',
        userId: USER,
        rows: [{ table, row }],
        now: NOW,
      });
      const before: DayTypeValues = { name: 'Allenamento', target: NO_TARGET, waterMl: null };
      const next = { ...before, target: FULL, waterMl: 3000 };
      await saveDayType(race.db, USER, allenamento.id, next, before, NOW);
      await race.pulled;
      expect(await targetOn(db, USER, allenamento.id, DAY)).toMatchObject(FULL);
      expect(await waterTarget(db, USER, allenamento.id)).toBe(3000);
    },
  );
});
