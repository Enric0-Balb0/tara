/**
 * Profilo e target di partenza (RF-160) sul telefono. Il profilo è una riga delle impostazioni
 * (`user_setting`, chiave `profile`), quindi sincronizzazione, export ed eliminazione la coprono
 * già; il peso è una pesata, i target sono quelli del tipo di giornata scelto. Si scrive tutto in
 * una volta, e solo se nel frattempo non è arrivato altro da un altro telefono.
 */

import { NO_TARGET, sameTarget } from '@/domain/dayTypeForm';
import { addDays, DEFAULT_MEAL_SLOTS, toLocalDate } from '@/domain/diary';
import {
  EMPTY_PROFILE,
  mergeProfile,
  parseProfile,
  type Profile,
  setupDone,
} from '@/domain/profile';
import { type MealCount, mealsFor } from '@/domain/profileForm';
import type { MacroTargets } from '@/domain/targets';
import { BACKFILL_DAYS, type WeightPoint } from '@/domain/weight';

import { archivedMealSlots, ensureMealSlots } from './diaryStore';
import { insertMealSlot, setAsideMealSlot, slotsInUse } from './mealSlotsStore';
import { IMPLICIT_AT } from './planFoodsStore';
import type { SqlDatabase } from './database/sql';
import { stampAbove } from './sync/syncApply';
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
 * "Salta": segna solo quando, così il questionario non torna. Un profilo già compilato resta
 * com'è, e un nome già scritto resta con la sua data: saltare non è una scelta da far vincere, e
 * un questionario di un altro telefono non ancora arrivato vince anche se è più vecchio
 * (`IMPLICIT_AT`). Un valore illeggibile invece va sostituito davvero, anche sul server.
 */
export async function skipSetup(db: SqlDatabase, userId: string, now: Date): Promise<void> {
  await db.withTransactionAsync(async (txn) => {
    const row = await txn.getFirstAsync<{ value: string; updated_at: string }>(
      'SELECT value, updated_at FROM user_setting WHERE user_id = ? AND key = ?',
      userId,
      PROFILE_KEY,
    );
    const stored = parseProfile(row?.value ?? null);
    if (setupDone(stored)) return;
    const value = mergeProfile(row?.value ?? null, { done_at: now.toISOString() });
    // Un millisecondo dopo il nome: se è già sul server, a parità di istante il server terrebbe
    // la riga senza la data e il questionario tornerebbe.
    const at =
      row === null
        ? IMPLICIT_AT
        : stored === null
          ? now.toISOString()
          : stampAbove(IMPLICIT_AT, row.updated_at);
    await writeProfile(txn, userId, value, at);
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
      ({ name, time }, index) => slots[index]?.name === name && slots[index]?.expectedTime === time,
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
  /** I target da usare; null: si salvano solo le misure e i target restano come sono. */
  target: MacroTargets | null;
  /** Quanti pasti; null se la domanda non c'era. */
  meals: MealCount | null;
}

const normalName = (name: string) => name.trim().toLowerCase();

/**
 * Il tipo di giornata di prima tra quelli di adesso: lo stesso id, o lo stesso nome, perché
 * l'unione del ripristino dà al tipo predefinito l'id di quello del server.
 */
export function sameDayType(
  dayTypes: readonly SetupDayType[],
  wanted: Pick<SetupDayType, 'id' | 'name'>,
): SetupDayType | undefined {
  return (
    dayTypes.find(({ id }) => id === wanted.id) ??
    dayTypes.find(({ name }) => normalName(name) === normalName(wanted.name))
  );
}

/** Le misure che le schermate mostravano: profilo, senza la data, e ultima pesata. */
const measuresOf = ({ profile, weight }: SetupData) =>
  JSON.stringify([{ ...EMPTY_PROFILE, ...profile, done_at: null }, weight]);

/** I target impostati, senza i tipi che non ne hanno: un tipo nuovo e vuoto non toglie niente. */
const targetsOf = ({ dayTypes }: SetupData) =>
  JSON.stringify(
    dayTypes
      .filter(({ target }) => !sameTarget(target, NO_TARGET))
      .map(({ target }) => JSON.stringify(target))
      .sort(),
  );

/**
 * Salva profilo, pesata, target (da oggi, RF-53) e pasti, tutto o niente. `changed`, senza
 * scrivere, se il contenuto non è più quello mostrato (`shown`): l'ha portato la
 * sincronizzazione, e sostituirlo lo decide l'utente, dopo averlo visto. I pasti si cambiano solo
 * se sono ancora i predefiniti mai usati.
 */
export async function saveSetup(
  db: SqlDatabase,
  userId: string,
  choice: SetupChoice,
  shown: SetupData,
  now: Date,
): Promise<'saved' | 'changed'> {
  let result: 'saved' | 'changed' = 'changed';
  await db.withTransactionAsync(async (txn) => {
    const current = await readSetup(txn, userId, now);
    if (measuresOf(current) !== measuresOf(shown)) return;
    if (choice.target !== null && targetsOf(current) !== targetsOf(shown)) return;
    const wanted = shown.dayTypes.find(({ id }) => id === choice.dayTypeId);
    const type = wanted && sameDayType(current.dayTypes, wanted);
    if (choice.target !== null && type === undefined) return;
    const stamp = now.toISOString();
    const today = toLocalDate(now);
    const profile = { ...choice.profile, done_at: stamp };
    await writeProfile(txn, userId, mergeProfile(current.stored, profile), stamp);
    if (choice.weightKg !== null) await writeWeight(txn, userId, today, choice.weightKg, now);
    if (choice.target !== null && type && !sameTarget(type.target, choice.target)) {
      await setTarget(txn, userId, type.id, today, choice.target, now);
    }
    if (choice.meals !== null && current.mealsFree) {
      await arrangeMeals(txn, userId, choice.meals, now);
    }
    result = 'saved';
  });
  return result;
}

/**
 * Dai cinque predefiniti a quelli voluti. Quelli in meno si archiviano, non si eliminano: una voce
 * che arriva dopo da un altro telefono si vede ancora, e il pasto si può ripristinare.
 */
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
      await setAsideMealSlot(db, userId, slot.id, now);
    }
  }
  for (const { name, time } of wanted) {
    if (!slots.some((slot) => slot.name === name)) await insertMealSlot(db, userId, name, time, now);
  }
}
