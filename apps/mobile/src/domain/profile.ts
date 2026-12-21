/**
 * Il profilo dell'utente (RF-160): ciò che serve a proporre i target, chiesto al primo accesso e
 * dal Profilo. Sta in una sola impostazione (`user_setting`, chiave `profile`), come JSON; il peso
 * non è qui, è una pesata. Ogni campo può mancare: chi salta il questionario ha solo `done_at`.
 */

export type Goal = 'cut' | 'maintenance' | 'bulk';
export type Sex = 'male' | 'female';
/** Allenamenti a settimana. */
export type Activity = '0-1' | '2-3' | '4-5' | '6+';

export interface Profile {
  name: string | null;
  goal: Goal | null;
  sex: Sex | null;
  /** L'anno, non l'età: così non invecchia, e non la data, che non serve. */
  birth_year: number | null;
  height_cm: number | null;
  activity: Activity | null;
  /** Quando si è finito, o saltato, il questionario. */
  done_at: string | null;
}

export const EMPTY_PROFILE: Profile = {
  name: null,
  goal: null,
  sex: null,
  birth_year: null,
  height_cm: null,
  activity: null,
  done_at: null,
};

export const MAX_NAME = 40;

export const GOALS: readonly { key: Goal; label: string; description: string }[] = [
  { key: 'cut', label: 'Cut', description: 'Perdere grasso tenendo il muscolo' },
  { key: 'maintenance', label: 'Mantenimento', description: 'Restare al peso di adesso' },
  { key: 'bulk', label: 'Bulk', description: 'Crescere con un aumento lento del peso' },
];

export const SEXES: readonly { key: Sex; label: string }[] = [
  { key: 'male', label: 'Uomo' },
  { key: 'female', label: 'Donna' },
];

export const ACTIVITIES: readonly { key: Activity; label: string }[] = [
  { key: '0-1', label: '0–1' },
  { key: '2-3', label: '2–3' },
  { key: '4-5', label: '4–5' },
  { key: '6+', label: '6+' },
];

/** L'oggetto JSON salvato, con tutti i suoi campi; null se manca o non è un oggetto. */
function storedObject(text: string | null): Record<string, unknown> | null {
  if (text === null) return null;
  try {
    const value: unknown = JSON.parse(text);
    return typeof value === 'object' && value !== null && !Array.isArray(value)
      ? (value as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

const oneOf = <T extends string>(options: readonly { key: T }[], value: unknown): T | null =>
  options.find(({ key }) => key === value)?.key ?? null;

const integer = (value: unknown): number | null =>
  typeof value === 'number' && Number.isInteger(value) ? value : null;

/** Il nome come si salva: senza spazi ai bordi, al massimo 40 caratteri, null se vuoto. */
export function cleanName(name: string): string | null {
  return name.trim().slice(0, MAX_NAME).trim() || null;
}

/** Il profilo salvato; null se non c'è o non si legge. Un campo non valido manca. */
export function parseProfile(text: string | null): Profile | null {
  const stored = storedObject(text);
  if (stored === null) return null;
  return {
    name: typeof stored.name === 'string' ? cleanName(stored.name) : null,
    goal: oneOf(GOALS, stored.goal),
    sex: oneOf(SEXES, stored.sex),
    birth_year: integer(stored.birth_year),
    height_cm: integer(stored.height_cm),
    activity: oneOf(ACTIVITIES, stored.activity),
    done_at: typeof stored.done_at === 'string' ? stored.done_at : null,
  };
}

/**
 * Il JSON da salvare: i campi del profilo sopra quelli già salvati. Un campo che questa versione
 * non conosce, scritto da una più nuova su un altro telefono, resta.
 */
export function mergeProfile(stored: string | null, profile: Profile): string {
  const merged: Record<string, unknown> = { ...storedObject(stored), ...profile };
  return JSON.stringify(
    Object.fromEntries(Object.entries(merged).filter(([, value]) => value !== null)),
  );
}

export const birthYearFrom = (ageYears: number, year: number): number => year - ageYears;

export const ageIn = (birthYear: number, year: number): number => year - birthYear;

/** La riga "Obiettivo e misure" del Profilo: "Marco · Cut", o a cosa serve. */
export function profileSummary(profile: Profile | null): string {
  const goal = GOALS.find(({ key }) => key === profile?.goal)?.label;
  const parts = [profile?.name, goal].filter((part) => part != null);
  return goal === undefined ? 'Calcola i target dalle tue misure' : parts.join(' · ');
}
