/**
 * Tipi di giornata nei giorni della settimana (RF-164): facoltativa e spenta di base. Come i
 * target ha una storia, ogni versione vale da una data: cambiarla o spegnerla vale da oggi, e i
 * giorni prima restano con la regola di allora. Il tipo scelto a mano per un giorno vince sempre.
 *
 * I campi che questa versione non conosce, della settimana e di ogni sua versione, restano
 * com'erano: può averli scritti un'app più recente su un altro telefono.
 */

/** I giorni della settimana, lunedì primo. */
export const WEEKDAYS: readonly string[] = [
  'Lunedì',
  'Martedì',
  'Mercoledì',
  'Giovedì',
  'Venerdì',
  'Sabato',
  'Domenica',
];

/** Il tipo di ogni giorno, da lunedì a domenica; null = nessuno, vale il primo tipo. */
export type WeekDays = readonly (string | null)[];

export interface WeekVersion {
  /** Il primo giorno in cui vale, "AAAA-MM-GG". */
  from: string;
  /** null = spenta. */
  days: WeekDays | null;
}

export interface WeekPlan {
  /** In ordine di data, una per giorno. Prima della prima, la settimana è spenta. */
  versions: readonly WeekVersion[];
  /** Con la settimana spenta, i giorni com'erano: riaccesa, riparte da qui. */
  last: WeekDays | null;
}

export const NO_WEEK: WeekPlan = { versions: [], last: null };

/** Il giorno della settimana di una data "AAAA-MM-GG", da 0 (lunedì) a 6. In UTC: niente ora legale. */
export function weekdayOf(date: string): number {
  const [year = 1970, month = 1, day = 1] = date.split('-').map(Number);
  return (new Date(Date.UTC(year, month - 1, day)).getUTCDay() + 6) % 7;
}

const parseDays = (value: unknown): WeekDays | null =>
  Array.isArray(value)
    ? WEEKDAYS.map((_, index) => (typeof value[index] === 'string' ? value[index] : null))
    : null;

function parseVersion(value: unknown): WeekVersion {
  const { from, days } = value as { from?: unknown; days?: unknown };
  if (typeof from !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(from)) throw new Error('from');
  const parsed = parseDays(days);
  if (parsed === null && days !== null) throw new Error('days');
  return { ...(value as object), from, days: parsed };
}

/** La settimana salvata (JSON); illeggibile vale spenta. */
export function parseWeekPlan(text: string | null): WeekPlan {
  if (text === null) return NO_WEEK;
  try {
    const stored = JSON.parse(text) as { versions: unknown[]; last?: unknown };
    const { versions, last } = stored;
    // Una versione per data: con due vale l'ultima scritta.
    const byDate = new Map(versions.map(parseVersion).map((version) => [version.from, version]));
    return {
      ...stored,
      versions: [...byDate.values()].sort((a, b) => (a.from < b.from ? -1 : 1)),
      last: parseDays(last),
    };
  } catch {
    return NO_WEEK;
  }
}

/** I giorni della settimana in vigore in una data; null se quel giorno era spenta. */
export function weekDaysOn(plan: WeekPlan, date: string): WeekDays | null {
  return plan.versions.findLast((version) => version.from <= date)?.days ?? null;
}

const sameDays = (a: WeekDays | null, b: WeekDays | null) =>
  JSON.stringify(a) === JSON.stringify(b);

/**
 * La settimana cambiata da `today` in poi (null = spenta). Più modifiche nello stesso giorno
 * correggono la stessa versione, e una versione uguale a quella prima non si scrive: la storia
 * resta corta senza cambiare i giorni passati.
 */
export function changeWeek(plan: WeekPlan, today: string, days: WeekDays | null): WeekPlan {
  const past = plan.versions.filter((version) => version.from < today);
  const current = plan.versions.find((version) => version.from === today);
  // Con campi che non conosciamo la versione di oggi dice qualcosa in più: non si toglie.
  const known = Object.keys(current ?? {}).every((key) => key === 'from' || key === 'days');
  const versions =
    known && sameDays(past.at(-1)?.days ?? null, days)
      ? past
      : [...past, { ...current, from: today, days }];
  const last = days === null ? (weekDaysOn(plan, today) ?? plan.last) : null;
  return { ...plan, versions, last };
}

/** I giorni come valgono con i tipi che ci sono: senza tipo, o con uno eliminato, il primo. */
export function resolveWeek(days: WeekDays | null, typeIds: readonly string[]): string[] {
  return WEEKDAYS.map((_, index) => {
    const id = days?.[index];
    return id != null && typeIds.includes(id) ? id : typeIds[0]!;
  });
}

/** La stessa settimana con gli id dei tipi cambiati, in tutta la storia. */
export function mapWeekTypes(plan: WeekPlan, ids: ReadonlyMap<string, string>): WeekPlan {
  const mapped = (days: WeekDays | null) =>
    days && days.map((id) => (id === null ? null : (ids.get(id) ?? id)));
  return {
    ...plan,
    versions: plan.versions.map((version) => ({ ...version, days: mapped(version.days) })),
    last: mapped(plan.last),
  };
}

/** I tipi a cui punta la settimana: in tutta la storia e nei giorni ricordati da spenta. */
export function weekTypes(plan: WeekPlan): Set<string> {
  const days = [...plan.versions.map((version) => version.days), plan.last];
  return new Set(days.flatMap((week) => week ?? []).filter((id) => id !== null));
}

/** Perché oggi non segue la settimana appena cambiata: il suo tipo è già fissato. */
export function todayKeptText(typeName: string, hasEntries: boolean): string {
  const why = hasEntries ? ', perché ci sono già registrazioni' : '';
  return `Il tipo di giornata di oggi resta ${typeName}${why}. Puoi cambiarlo in Oggi.`;
}

/** Che cosa succede eliminando un tipo di giornata, per la conferma. */
export function deleteDayTypeText(input: {
  name: string;
  /** Il primo tipo che resta. */
  fallback: string | undefined;
  /** Con "Alimenti nel piano" acceso cambia anche il piano. */
  withFoods: boolean;
  /** La settimana: accesa, spenta ma usata in passato, o mai usata. */
  week: 'on' | 'past' | 'never';
}): string {
  const { name, fallback, withFoods, week } = input;
  const kept = "Le registrazioni già nel diario restano invariate.";
  if (fallback === undefined) return kept;
  const targets = `con i suoi target${withFoods ? ' e il suo piano' : ''}`;
  if (week === 'on') {
    return `Nei giorni della settimana ${name} viene sostituito da ${fallback}, ${targets}. Le date con il tipo ${name} seguono i giorni della settimana. ${kept}`;
  }
  const then =
    week === 'past'
      ? '; quelle del periodo con i giorni della settimana attivi seguono l’impostazione di allora'
      : '';
  return `Le giornate di tipo ${name} passano a ${fallback}, ${targets}${then}. ${kept}`;
}
