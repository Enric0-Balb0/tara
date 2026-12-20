/**
 * Profilo e target di partenza (RF-160) sul telefono. Il profilo è una riga delle impostazioni
 * (`user_setting`, chiave `profile`), quindi sincronizzazione, export ed eliminazione la coprono
 * già; il peso è una pesata, i target sono quelli del tipo di giornata scelto. Si scrive tutto in
 * una volta, e solo se nel frattempo non è arrivato altro da un altro telefono.
 */

import { NO_TARGET, sameTarget } from '@/domain/dayTypeForm';
import { addDays, DEFAULT_MEAL_SLOTS, toLocalDate } from '@/domain/diary';
import { EMPTY_PROFILE, mergeProfile, parseProfile, type Profile } from '@/domain/profile';
import { type MealCount, mealsFor } from '@/domain/profileForm';
import type { MacroTargets } from '@/domain/targets';
import { BACKFILL_DAYS, type WeightPoint } from '@/domain/weight';

import { archivedMealSlots, ensureMealSlots } from './diaryStore';
import { addMealSlot, removeMealSlot, slotsInUse } from './mealSlotsStore';
import { IMPLICIT_AT } from './planFoodsStore';
import type { SqlDatabase } from './sql';
import { ensureDayTypes, setTarget, targetOn } from './targetsStore';
import { weights, writeWeight } from './weightStore';

export const PROFILE_KEY = 'profile';

async function storedProfile(db: SqlDatabase, userId: string): Promise<string | null> {
  const row = await db.getFirstAsync<{ value: string }>(
    'SELECT value FROM user_setting WHERE user_id = ? AND key = ?',
    userId,
    PROFILE_KEY,
  );
  return row?.value ?? null;
}

/** Il profilo salvato; null se non c'è o non si legge. */
export async function savedProfile(db: SqlDatabase, userId: string): Promise<Profile | null> {
  return parseProfile(await storedProfile(db, userId));
}

async function writeProfile(
  db: SqlDatabase,
  userId: string,
  value: string,
  updatedAt: string,
): Promise<void> {
  await db.runAsync(
    `INSERT INTO user_setting (user_id, key, value, updated_at) VALUES (?, ?, ?, ?)
     ON CONFLICT (user_id, key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
    userId,
    PROFILE_KEY,
    value,
    updatedAt,
  );
}

/**
 * "Salta": segna solo quando, così il questionario non torna. Un profilo che c'è già resta com'è;
 * uno di un altro telefono non ancora arrivato vince anche se è più vecchio (`IMPLICIT_AT`). Un
 * valore illeggibile invece va sostituito davvero, anche sul server.
 */
export async function skipSetup(db: SqlDatabase, userId: string, now: Date): Promise<void> {
  await db.withTransactionAsync(async () => {
    const stored = await storedProfile(db, userId);
    if (parseProfile(stored) !== null) return;
    const value = mergeProfile(null, { ...EMPTY_PROFILE, done_at: now.toISOString() });
    await writeProfile(db, userId, value, stored === null ? IMPLICIT_AT : now.toISOString());
  });
}

export interface SetupDayType {
  id: string;
  name: string;
  /** Il target in vigore oggi. */
  target: MacroTargets;
}

/** Ciò da cui partono le tre schermate. */
export interface SetupData {
  /** Il profilo com'è salvato, per accorgersi se cambia mentre si compila. */
  stored: string | null;
  profile: Profile | null;
  /** L'ultima pesata, se è di questi 14 giorni. */
  weight: WeightPoint | null;
  dayTypes: SetupDayType[];
  /** I pasti sono ancora i predefiniti e nessuno è stato usato: si può scegliere quanti. */
  mealsFree: boolean;
}

/** Legge i dati, dopo aver creato i predefiniti come fanno Oggi e il Piano. */
export async function loadSetup(db: SqlDatabase, userId: string, now: Date): Promise<SetupData> {
  await ensureDayTypes(db, userId, now);
  await ensureMealSlots(db, userId, now);
  return readSetup(db, userId, now);
}

async function readSetup(db: SqlDatabase, userId: string, now: Date): Promise<SetupData> {
  const today = toLocalDate(now);
  const stored = await storedProfile(db, userId);
  const recent = await weights(db, userId, addDays(today, -BACKFILL_DAYS), today);
  const dayTypes: SetupDayType[] = [];
  for (const { id, name } of await ensureDayTypes(db, userId, now)) {
    const { kcal, protein_g, carbs_g, fat_g } =
      (await targetOn(db, userId, id, today)) ?? NO_TARGET;
    dayTypes.push({ id, name, target: { kcal, protein_g, carbs_g, fat_g } });
  }
  return {
    stored,
    profile: parseProfile(stored),
    weight: recent.at(-1) ?? null,
    dayTypes,
    mealsFree: await defaultMealsUnused(db, userId, now),
  };
}

async function defaultMealsUnused(db: SqlDatabase, userId: string, now: Date): Promise<boolean> {
  const slots = await ensureMealSlots(db, userId, now);
  const untouched =
    slots.length === DEFAULT_MEAL_SLOTS.length &&
    DEFAULT_MEAL_SLOTS.every(
      ({ name, time }, index) =>
        slots[index]?.name === name && slots[index]?.expectedTime === time,
    );
  if (!untouched || (await archivedMealSlots(db, userId)).length > 0) return false;
  return (await slotsInUse(db, userId)).size === 0;
}

export type ProfileChoice = Omit<Profile, 'done_at'>;

export interface SetupChoice {
  profile: ProfileChoice;
  /** Il peso da segnare oggi; null se è ancora quello della pesata recente. */
  weightKg: number | null;
  dayTypeId: string;
  target: MacroTargets;
  /** Quanti pasti; null se la domanda non c'era. */
  meals: MealCount | null;
}

/** Ciò che le schermate mostravano e che un altro telefono può aver cambiato. */
const fingerprint = ({ stored, weight, dayTypes }: SetupData) =>
  JSON.stringify([stored, weight, dayTypes]);

/**
 * Salva profilo, pesata, target (da oggi, RF-53) e pasti, tutto o niente. `changed`, senza
 * scrivere, se i dati non sono più quelli mostrati (`shown`): li ha portati la sincronizzazione, e
 * sostituirli lo decide l'utente, dopo averli visti. I pasti si cambiano solo se sono ancora i
 * predefiniti mai usati.
 */
export async function saveSetup(
  db: SqlDatabase,
  userId: string,
  choice: SetupChoice,
  shown: SetupData,
  now: Date,
): Promise<'saved' | 'changed'> {
  let result: 'saved' | 'changed' = 'changed';
  await db.withTransactionAsync(async () => {
    const current = await readSetup(db, userId, now);
    if (fingerprint(current) !== fingerprint(shown)) return;
    const type = current.dayTypes.find(({ id }) => id === choice.dayTypeId);
    if (type === undefined) return;
    const stamp = now.toISOString();
    const today = toLocalDate(now);
    const profile = { ...choice.profile, done_at: stamp };
    await writeProfile(db, userId, mergeProfile(current.stored, profile), stamp);
    if (choice.weightKg !== null) await writeWeight(db, userId, today, choice.weightKg, now);
    if (!sameTarget(type.target, choice.target)) {
      await setTarget(db, userId, type.id, today, choice.target, now);
    }
    if (choice.meals !== null && current.mealsFree) {
      await arrangeMeals(db, userId, choice.meals, now);
    }
    result = 'saved';
  });
  return result;
}

/** Dai cinque predefiniti a quelli voluti: toglie e aggiunge, senza toccare gli altri. */
async function arrangeMeals(
  db: SqlDatabase,
  userId: string,
  count: MealCount,
  now: Date,
): Promise<void> {
  const slots = await ensureMealSlots(db, userId, now);
  const wanted = mealsFor(count);
  for (const slot of slots) {
    if (!wanted.some(({ name }) => name === slot.name)) {
      await removeMealSlot(db, userId, slot.id, now);
    }
  }
  for (const { name, time } of wanted) {
    if (!slots.some((slot) => slot.name === name)) await addMealSlot(db, userId, name, time, now);
  }
}
