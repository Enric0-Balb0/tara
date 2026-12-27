import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  DEFAULT_REMINDER_SETTINGS,
  type Reminder,
  reminderDates,
  upcomingReminders,
} from '@/domain/reminders';
import type { DayRule } from '@/domain/supplements';

import { grantConsent, revokeConsent } from './account/consentStore';
import { exportPersonalData, wipePersonalData } from './account/privacyStore';
import { initDatabase } from './database/schema';
import type { SqlDatabase } from './database/sql';
import { ensureMealSlots } from './diaryStore';
import { archiveMealSlot, setMealSlotTime } from './mealSlotsStore';
import { IMPLICIT_AT } from './planFoodsStore';
import {
  activeReminders,
  changeReminderSettings,
  REMINDERS_KEY,
  reminderSettings,
  setSupplementReminders,
  supplementRemindersOn,
} from './remindersStore';
import {
  saveSupplement,
  setIntake,
  supplementDay,
  suspendSupplement,
  takeAll,
} from './supplementsStore';
import { initialPullKey } from './sync/syncRestore';
import { queuedKeys } from './sync/syncOutbox';
import { setDayType } from './targetsStore';
import { trainingAndRest } from './testing/dayTypes';
import { openTestDatabase } from './testing/nodeDatabase';
import { markRestored } from './testing/restored';
import { setWeekDay, setWeekEnabled } from './weekPlanStore';

const USER = '0195f1a2-0000-7000-8000-000000000001';
const OTHER = '0195f1a2-0000-7000-8000-000000000002';
/** Lunedì 28 dicembre 2026, le 6 a Roma. */
const NOW = new Date('2026-12-28T05:00:00.000Z');
const TODAY = '2026-12-28';
const TOMORROW = '2026-12-29';

let db: SqlDatabase;

beforeEach(async () => {
  vi.stubEnv('TZ', 'Europe/Rome');
  db = openTestDatabase();
  await initDatabase(db);
  await markRestored(db, USER, OTHER);
  await grantConsent(db, USER, NOW, null);
  await grantConsent(db, OTHER, NOW, null);
});
afterEach(() => {
  vi.unstubAllEnvs();
});

const stored = () =>
  db.getFirstAsync<{ value: string; updated_at: string }>(
    'SELECT value, updated_at FROM user_setting WHERE user_id = ? AND key = ?',
    USER,
    REMINDERS_KEY,
  );

describe('scelte dei promemoria', () => {
  it('senza scelte valgono quelle proposte', async () => {
    expect(await reminderSettings(db, USER)).toEqual(DEFAULT_REMINDER_SETTINGS);
  });

  it('salva solo ciò che cambia, e un orario tolto resta tolto', async () => {
    await changeReminderSettings(db, USER, { pre_workout: '17:30', names: true }, NOW);
    await changeReminderSettings(db, USER, { wake: null }, NOW);
    expect(await reminderSettings(db, USER)).toEqual({
      ...DEFAULT_REMINDER_SETTINGS,
      pre_workout: '17:30',
      names: true,
      wake: null,
    });
    await changeReminderSettings(db, USER, { pre_workout: null, wake: '06:30' }, NOW);
    expect(await reminderSettings(db, USER)).toMatchObject({ pre_workout: null, wake: '06:30' });
    expect(await reminderSettings(db, OTHER)).toEqual(DEFAULT_REMINDER_SETTINGS);
  });

  it('un campo senza valore resta com’era: solo null toglie l’orario', async () => {
    await changeReminderSettings(db, USER, { wake: '06:00' }, NOW);
    await changeReminderSettings(db, USER, { wake: undefined, bedtime: '22:00' }, NOW);
    expect(await reminderSettings(db, USER)).toMatchObject({ wake: '06:00', bedtime: '22:00' });
  });

  it('un orario non valido si rifiuta e non scrive niente', async () => {
    for (const change of [{ bedtime: '25:99' }, { wake: '7' }, { quiet_from: '' }]) {
      await expect(
        changeReminderSettings(db, USER, { names: true, ...change }, NOW),
      ).rejects.toThrow('Orario non valido');
    }
    expect(await stored()).toBeNull();
  });

  it('i campi di una versione più recente restano', async () => {
    await db.runAsync(
      'INSERT INTO user_setting (user_id, key, value, updated_at) VALUES (?, ?, ?, ?)',
      USER,
      REMINDERS_KEY,
      '{"weigh_in_days":[0,3],"bedtime":"23:30"}',
      NOW.toISOString(),
    );
    await changeReminderSettings(db, USER, { bedtime: '22:00' }, NOW);
    expect(JSON.parse((await stored())!.value)).toEqual({
      weigh_in_days: [0, 3],
      bedtime: '22:00',
    });
  });

  it('prima del ripristino vince la riga del server', async () => {
    await db.runAsync('DELETE FROM sync_state WHERE key = ?', initialPullKey(USER));
    await changeReminderSettings(db, USER, { names: true }, NOW);
    expect((await stored())?.updated_at).toBe(IMPLICIT_AT);
  });
});

describe('accesi su questo telefono', () => {
  it('spenti finché non si accendono, ognuno per il suo account', async () => {
    expect(await supplementRemindersOn(db, USER)).toBe(false);
    await setSupplementReminders(db, USER, true);
    await setSupplementReminders(db, USER, true);
    expect(await supplementRemindersOn(db, USER)).toBe(true);
    expect(await supplementRemindersOn(db, OTHER)).toBe(false);
    await setSupplementReminders(db, USER, false);
    expect(await supplementRemindersOn(db, USER)).toBe(false);
  });

  it('non parte per gli altri telefoni e non è nell’export; le scelte invece sì', async () => {
    const queued = async () => (await queuedKeys(db, USER, 'user_setting')).length;
    const before = await queued();
    await setSupplementReminders(db, USER, true);
    expect(await queued()).toBe(before);
    expect(JSON.stringify(await exportPersonalData(db, USER, NOW))).not.toContain('reminders');
    await changeReminderSettings(db, USER, { names: true }, NOW);
    expect(await queued()).toBe(before + 1);
    const { tables } = await exportPersonalData(db, USER, NOW);
    expect(tables.user_setting).toContainEqual(expect.objectContaining({ key: REMINDERS_KEY }));
  });

  it('cancellare i dati li spegne e toglie le scelte, senza toccare un altro account', async () => {
    for (const user of [USER, OTHER]) {
      await setSupplementReminders(db, user, true);
      await changeReminderSettings(db, user, { names: true }, NOW);
    }
    await wipePersonalData(db, USER);
    expect(await supplementRemindersOn(db, USER)).toBe(false);
    expect(await reminderSettings(db, USER)).toEqual(DEFAULT_REMINDER_SETTINGS);
    expect(await supplementRemindersOn(db, OTHER)).toBe(true);
    expect((await reminderSettings(db, OTHER)).names).toBe(true);
  });

  it('una scrittura arrivata dopo la pulizia non li riaccende', async () => {
    await wipePersonalData(db, USER);
    await setSupplementReminders(db, USER, true);
    await changeReminderSettings(db, USER, { names: true }, NOW);
    expect(await supplementRemindersOn(db, USER)).toBe(false);
    expect(await stored()).toBeNull();
  });
});

describe('activeReminders', () => {
  const BREAKFAST = 'Colazione';
  const meal = async (name: string) =>
    (await ensureMealSlots(db, USER, NOW)).find((slot) => slot.name === name)!.id;

  /** Un integratore a colazione e prima di dormire. */
  async function add(name: string, days: DayRule = { kind: 'all' }): Promise<string> {
    const input = {
      id: null,
      name,
      brand: null,
      kind: null,
      note: null,
      labelValues: null,
      dose: 1,
      unit: 'capsule',
      places: [
        { moment: 'meal', meal: await meal(BREAKFAST) },
        { moment: 'bedtime', meal: null },
      ] as const,
      days,
      start: '2026-12-01',
      end: null,
    };
    return saveSupplement(db, USER, input, TODAY, NOW);
  }

  const on = (reminders: readonly Reminder[], date: string) =>
    reminders
      .filter((reminder) => reminder.date === date)
      .map(({ at, items }) => {
        const time = `${at.getHours()}:${String(at.getMinutes()).padStart(2, '0')}`;
        const doses = items.flatMap((item) => item.doses.map((dose) => dose.name));
        return `${time} ${items.map((item) => item.place).join(' e ')}: ${doses.join(', ')}`;
      });

  const plannedReminders = async (now: Date) => {
    const active = await activeReminders(db, USER, now);
    return upcomingReminders(active!.days, active!.settings, now);
  };

  beforeEach(() => setSupplementReminders(db, USER, true));

  it('spenti su questo telefono: niente da programmare', async () => {
    expect(await activeReminders(db, USER, NOW)).not.toBeNull();
    await setSupplementReminders(db, USER, false);
    expect(await activeReminders(db, USER, NOW)).toBeNull();
    expect(await activeReminders(db, OTHER, NOW)).toBeNull();
  });

  it('senza un consenso valido niente da programmare, anche se sono accesi', async () => {
    await revokeConsent(db, USER, NOW);
    expect(await activeReminders(db, USER, NOW)).toBeNull();
    await grantConsent(db, USER, NOW, null);
    expect(await activeReminders(db, USER, NOW)).not.toBeNull();
    // Dato per un'informativa di prima: l'app lo chiede di nuovo, e intanto non ricorda niente.
    await db.runAsync("UPDATE consent_record SET policy_version = '2026-01-01'");
    expect(await activeReminders(db, USER, NOW)).toBeNull();
  });

  it('quattordici giorni, con gli orari dei pasti e quelli scelti', async () => {
    await add('Omega 3');
    await changeReminderSettings(db, USER, { bedtime: '22:00' }, NOW);
    await setMealSlotTime(db, USER, await meal(BREAKFAST), '08:15', NOW);
    const reminders = await plannedReminders(NOW);
    expect(reminders).toHaveLength(28);
    expect(on(reminders, TODAY)).toEqual([
      '8:15 Colazione: Omega 3',
      '22:00 Prima di dormire: Omega 3',
    ]);
    expect(reminders.at(-1)?.date).toBe('2027-01-10');
  });

  it('segue i segni di ogni giorno, le sospensioni e i pasti archiviati', async () => {
    await add('Omega 3');
    const zinc = await add('Zinco');
    const { groups } = await supplementDay(db, USER, TODAY);
    await setIntake(db, USER, TODAY, groups[0]!.doses[0]!, 'skipped', NOW);
    await takeAll(db, USER, TOMORROW, NOW);
    let reminders = await plannedReminders(NOW);
    expect(on(reminders, TODAY)).toEqual([
      '7:30 Colazione: Zinco',
      '22:30 Prima di dormire: Omega 3, Zinco',
    ]);
    expect(on(reminders, TOMORROW)).toEqual([]);
    await suspendSupplement(db, USER, zinc, TODAY, NOW);
    await archiveMealSlot(db, USER, await meal(BREAKFAST), NOW);
    reminders = await plannedReminders(NOW);
    expect(on(reminders, TODAY)).toEqual(['22:30 Prima di dormire: Omega 3']);
  });

  it('per ogni giorno le stesse dosi che Oggi mostra da segnare', async () => {
    const [training, rest] = await trainingAndRest(db, USER, NOW);
    await add('Omega 3');
    await add('Creatina', { kind: 'types', ids: [training!.id] });
    await add('Magnesio', { kind: 'types', ids: [rest!.id] });
    await setWeekEnabled(db, USER, true, NOW);
    for (const weekday of [1, 3, 6]) await setWeekDay(db, USER, weekday, rest!.id, NOW);
    await setDayType(db, USER, '2027-01-01', rest!.id, NOW);
    const reminders = await plannedReminders(NOW);
    const seen = new Set<string>();
    for (const date of reminderDates(NOW).slice(1)) {
      const { groups } = await supplementDay(db, USER, date);
      const open = groups.flatMap(({ doses }) => doses).map((dose) => dose.doseId);
      const reminded = reminders
        .filter((reminder) => reminder.date === date)
        .flatMap(({ items }) => items.flatMap(({ doses }) => doses.map((dose) => dose.doseId)));
      expect(reminded.sort()).toEqual(open.sort());
      seen.add(reminded.join());
    }
    // Allenamento e riposo danno davvero due giornate diverse.
    expect(seen.size).toBe(2);
  });
});
