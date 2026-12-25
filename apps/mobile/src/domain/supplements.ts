/**
 * Integratori (RF-80, RF-81, RF-82): che cosa si prende, quando e per quanto, e la spunta del
 * giorno. Il programma di un integratore è una storia di versioni in un JSON solo
 * (`supplement.schedule`): per una data vale l'ultima versione cominciata, quindi cambiare dose
 * o sospendere non tocca i giorni passati. Tara non propone mai una dose.
 *
 * I campi che questa versione dell'app non conosce restano com'erano, come in `weekPlan.ts`.
 */

import { addDays, dayAndMonth } from './diary';
import { formatNumber } from './format';
import { WEEKDAYS, weekdayOf } from './weekPlan';

export type Moment = 'wake' | 'meal' | 'pre_workout' | 'post_workout' | 'bedtime';

/** I momenti lontani dai pasti, nell'ordine della giornata: i pasti stanno dopo il primo. */
export const MOMENTS: readonly {
  key: Exclude<Moment, 'meal'>;
  label: string;
}[] = [
  { key: 'wake', label: 'Al risveglio' },
  { key: 'pre_workout', label: 'Prima dell’allenamento' },
  { key: 'post_workout', label: 'Dopo l’allenamento' },
  { key: 'bedtime', label: 'Prima di dormire' },
];

/** Il pasto non c'è più (archiviato o eliminato): l'integratore resta, da sistemare. */
export const UNASSIGNED = 'Da assegnare';

/** Le unità di una dose, al singolare e al plurale. */
export const DOSE_UNITS = [
  { key: 'capsule', one: 'capsula', many: 'capsule' },
  { key: 'tablet', one: 'compressa', many: 'compresse' },
  { key: 'softgel', one: 'perla', many: 'perle' },
  { key: 'gummy', one: 'caramella', many: 'caramelle' },
  { key: 'sachet', one: 'bustina', many: 'bustine' },
  { key: 'scoop', one: 'misurino', many: 'misurini' },
  { key: 'vial', one: 'flaconcino', many: 'flaconcini' },
  { key: 'drop', one: 'goccia', many: 'gocce' },
  { key: 'spray', one: 'spruzzo', many: 'spruzzi' },
  { key: 'g', one: 'g', many: 'g' },
  { key: 'mg', one: 'mg', many: 'mg' },
  { key: 'ml', one: 'ml', many: 'ml' },
] as const;

export type DoseUnit = (typeof DOSE_UNITS)[number]['key'];

export interface DoseTime {
  /** L'identità della dose: la spunta del giorno punta qui. */
  id: string;
  moment: Moment;
  /** L'id del pasto, solo con `meal`. */
  meal: string | null;
}

export type DayRule =
  | { kind: 'all' }
  /** Da 0 (lunedì) a 6, come `weekdayOf`. */
  | { kind: 'week'; days: readonly number[] }
  /** Gli id dei tipi di giornata. */
  | { kind: 'types'; ids: readonly string[] };

/** Ciò che si sceglie nella scheda, senza le date. */
export interface Intake {
  dose: number;
  unit: string;
  times: readonly DoseTime[];
  days: DayRule;
}

export interface ScheduleVersion extends Intake {
  /** Il primo giorno in cui vale. */
  from: string;
  /** L'ultimo giorno; null = sempre. Prima di `from`: mai in vigore, sospeso il giorno stesso. */
  to: string | null;
}

export interface Schedule {
  /** In ordine di data, una per giorno d'inizio. */
  versions: readonly ScheduleVersion[];
}

export const NO_SCHEDULE: Schedule = { versions: [] };

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const MOMENT_KEYS: ReadonlySet<unknown> = new Set(['meal', ...MOMENTS.map(({ key }) => key)]);

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

function parseTime(value: unknown): DoseTime {
  if (!isRecord(value) || typeof value.id !== 'string') throw new Error('time');
  // Un momento di un'app più recente non si perde: finisce tra quelli da assegnare.
  const known = MOMENT_KEYS.has(value.moment);
  return {
    ...value,
    id: value.id,
    moment: known ? (value.moment as Moment) : 'meal',
    meal: known && typeof value.meal === 'string' ? value.meal : null,
  };
}

function parseDays(value: unknown): DayRule {
  if (isRecord(value)) {
    if (value.kind === 'all') return { kind: 'all' };
    if (value.kind === 'week' && Array.isArray(value.days)) {
      return {
        kind: 'week',
        days: value.days.filter((day) => typeof day === 'number'),
      };
    }
    if (value.kind === 'types' && Array.isArray(value.ids)) {
      return {
        kind: 'types',
        ids: value.ids.filter((id) => typeof id === 'string'),
      };
    }
  }
  throw new Error('days');
}

function parseVersion(value: unknown): ScheduleVersion {
  if (!isRecord(value)) throw new Error('version');
  const { from, to, dose, unit, times } = value;
  if (typeof from !== 'string' || !DATE.test(from)) throw new Error('from');
  if (to !== null && (typeof to !== 'string' || !DATE.test(to))) throw new Error('to');
  if (typeof dose !== 'number' || !(dose > 0) || typeof unit !== 'string') throw new Error('dose');
  if (!Array.isArray(times)) throw new Error('times');
  return {
    ...value,
    from,
    to,
    dose,
    unit,
    times: times.map(parseTime),
    days: parseDays(value.days),
  };
}

/** Il programma salvato, o null se questa versione dell'app non lo sa leggere. */
export function readSchedule(text: string): Schedule | null {
  try {
    const stored = JSON.parse(text) as Schedule;
    const byDate = new Map(stored.versions.map(parseVersion).map((v) => [v.from, v]));
    return {
      ...stored,
      versions: [...byDate.values()].sort((a, b) => (a.from < b.from ? -1 : 1)),
    };
  } catch {
    return null;
  }
}

/** Per leggere e basta: illeggibile vale vuoto, e Oggi si apre lo stesso. */
export function parseSchedule(text: string): Schedule {
  return readSchedule(text) ?? NO_SCHEDULE;
}

const inForce = (version: ScheduleVersion, date: string) =>
  version.from <= date && (version.to === null || date <= version.to);

/** La versione in vigore in una data, o null: non ancora iniziato, finito o sospeso. */
export function versionOn(schedule: Schedule, date: string): ScheduleVersion | null {
  const last = schedule.versions.findLast((version) => version.from <= date);
  return last && inForce(last, date) ? last : null;
}

/**
 * L'ultima scelta fatta, in vigore o no: ogni modifica sostituisce ciò che viene dopo, quindi è
 * sempre l'ultima versione. È quella che la scheda riapre e che «Riprendi» rimette in uso.
 */
export function lastChoice(schedule: Schedule): ScheduleVersion | null {
  return schedule.versions.at(-1) ?? null;
}

export type SupplementState = 'active' | 'upcoming' | 'stopped';

/**
 * Come sta un integratore dal giorno `today` in poi. Con oggi già segnato quel giorno è domani,
 * come per le modifiche: uno sospeso stasera risulta fermo subito.
 */
export function supplementState(schedule: Schedule, today: string): SupplementState {
  if (versionOn(schedule, today)) return 'active';
  return schedule.versions.some((v) => v.from > today && (v.to === null || v.to >= v.from))
    ? 'upcoming'
    : 'stopped';
}

/** Se si può ancora cambiare il giorno d'inizio: nessuna versione è già cominciata. */
export function startIsOpen(schedule: Schedule, today: string): boolean {
  return schedule.versions.every((version) => version.from > today);
}

const samePlace = (a: DoseTime, b: Pick<DoseTime, 'moment' | 'meal'>) =>
  a.moment === b.moment && a.meal === b.meal;

/**
 * I momenti scelti, con l'id che lo stesso posto aveva già in una versione qualunque: una dose
 * segnata su un telefono resta quella anche se intanto un altro ha cambiato la quantità.
 */
export function keepTimeIds(
  schedule: Schedule,
  places: readonly Pick<DoseTime, 'moment' | 'meal'>[],
  newId: () => string,
): DoseTime[] {
  const known = schedule.versions.flatMap((version) => version.times).reverse();
  return places.map(
    (place) =>
      known.find((time) => samePlace(time, place)) ?? {
        id: newId(),
        moment: place.moment,
        meal: place.meal,
      },
  );
}

/** Ciò che distingue due versioni, a parte l'inizio. Non il JSON: il server ne riordina i campi. */
const versionKey = ({ to, dose, unit, times, days }: ScheduleVersion) =>
  JSON.stringify([
    to,
    dose,
    unit,
    times.map((time) => JSON.stringify([time.id, time.moment, time.meal])).sort(),
    days.kind,
    days.kind === 'week'
      ? [...days.days].sort()
      : days.kind === 'types'
        ? [...days.ids].sort()
        : null,
  ]);

/**
 * Il programma con la scelta nuova da `effective` in poi: le versioni prima restano, quelle da
 * lì in avanti si sostituiscono. `start` è un inizio diverso, per chi non è ancora iniziato.
 * Se la scelta è quella di prima il programma resta lo stesso, anche se era finito.
 */
export function editSchedule(
  schedule: Schedule,
  effective: string,
  intake: Intake,
  to: string | null,
  start: string = effective,
): Schedule {
  const last = lastChoice(schedule);
  const next: ScheduleVersion = { ...last, ...intake, from: start, to };
  const moved = startIsOpen(schedule, effective) && start !== last?.from;
  if (last !== null && !moved && versionKey(next) === versionKey(last)) return schedule;
  return {
    ...schedule,
    versions: [
      ...schedule.versions.filter((version) => version.from < effective && version.from < start),
      next,
    ],
  };
}

/** Fermo da `from` in poi: l'ultima scelta resta, chiusa, per riprenderla. */
export function suspendSchedule(schedule: Schedule, from: string): Schedule {
  const end = addDays(from, -1);
  const close = (version: ScheduleVersion) =>
    version.to === null || version.to > end ? { ...version, to: end } : version;
  const last = lastChoice(schedule);
  if (last === null) return schedule;
  // Una scelta non ancora in vigore si chiude prima del suo inizio: non lo sarà mai.
  const earlier = schedule.versions.filter((version) => version !== last && version.from <= end);
  return { ...schedule, versions: [...earlier, last].map(close) };
}

/** Di nuovo in uso da `from`, come l'ultima volta e senza fine. */
export function resumeSchedule(schedule: Schedule, from: string): Schedule {
  const last = lastChoice(schedule);
  if (last === null) return schedule;
  // Sospeso prima di cominciare: resta il giorno d'inizio che era stato scelto.
  const start = startIsOpen(schedule, from) ? last.from : from;
  return editSchedule(schedule, from, last, null, start);
}

/** Lo stesso programma con gli id di pasti e tipi cambiati, in tutta la storia (ripristino). */
export function mapSchedule(schedule: Schedule, ids: ReadonlyMap<string, string>): Schedule {
  const swap = (id: string) => ids.get(id) ?? id;
  return {
    ...schedule,
    versions: schedule.versions.map((version) => ({
      ...version,
      times: version.times.map((time) => ({
        ...time,
        meal: time.meal === null ? null : swap(time.meal),
      })),
      days:
        version.days.kind === 'types'
          ? { kind: 'types', ids: version.days.ids.map(swap) }
          : version.days,
    })),
  };
}

/** I tipi di giornata a cui punta un programma, in tutta la storia. */
export function scheduleTypes(schedule: Schedule): Set<string> {
  return new Set(schedule.versions.flatMap(({ days }) => (days.kind === 'types' ? days.ids : [])));
}

function daysMatch(rule: DayRule, date: string, dayTypeId: string | undefined): boolean {
  if (rule.kind === 'all') return true;
  if (rule.kind === 'week') return rule.days.includes(weekdayOf(date));
  return dayTypeId !== undefined && rule.ids.includes(dayTypeId);
}

export type IntakeStatus = 'taken' | 'skipped';

/** Una dose segnata in un giorno, come sta nel database. */
export interface Mark {
  id: string;
  supplementId: string;
  doseId: string;
  status: IntakeStatus;
  name: string;
  place: string;
  dose: number;
  unit: string;
}

export interface DayDose {
  doseId: string;
  supplementId: string;
  name: string;
  dose: number;
  unit: string;
  place: string;
  /** null: non segnata, che non vuol dire non presa. */
  status: IntakeStatus | null;
}

export interface DayGroup {
  place: string;
  doses: DayDose[];
}

export interface DayInput {
  date: string;
  /** Il tipo di quel giorno (RF-51, RF-164). */
  dayTypeId: string | undefined;
  /** I pasti attivi, nel loro ordine. */
  meals: readonly { id: string; name: string }[];
  supplements: readonly { id: string; name: string; schedule: Schedule }[];
  marks: readonly Mark[];
}

/** Dove cade una dose: il momento, il pasto con il nome di adesso, o "Da assegnare". */
export function placeName(
  time: Pick<DoseTime, 'moment' | 'meal'>,
  meals: readonly { id: string; name: string }[],
): string {
  const moment = MOMENTS.find(({ key }) => key === time.moment);
  return moment?.label ?? meals.find((meal) => meal.id === time.meal)?.name ?? UNASSIGNED;
}

/**
 * Le dosi di un giorno, per posto e nell'ordine della giornata. Una dose già segnata mostra la
 * copia di allora, e resta anche se il programma non la prevede più: per esempio cambiando il
 * tipo di giornata dopo la spunta.
 */
export function dayDoses({ date, dayTypeId, meals, supplements, marks }: DayInput): DayGroup[] {
  // Le dosi segnate che il programma non prevede più restano qui, e si aggiungono in fondo.
  const byDose = new Map(marks.map((mark) => [mark.doseId, mark]));
  const doses: DayDose[] = [];
  for (const { id, name, schedule } of supplements) {
    const version = versionOn(schedule, date);
    if (version === null || !daysMatch(version.days, date, dayTypeId)) continue;
    for (const time of version.times) {
      const mark = byDose.get(time.id);
      byDose.delete(time.id);
      const place = placeName(time, meals);
      doses.push({
        doseId: time.id,
        supplementId: id,
        name: mark?.name ?? name,
        dose: mark?.dose ?? version.dose,
        unit: mark?.unit ?? version.unit,
        // Il nome del pasto è quello di adesso, come nel diario; quello di allora se non c'è più.
        place: place === UNASSIGNED && mark ? mark.place : place,
        status: mark?.status ?? null,
      });
    }
  }
  for (const { doseId, supplementId, name, dose, unit, place, status } of byDose.values()) {
    doses.push({ doseId, supplementId, name, dose, unit, place, status });
  }
  const [wake, ...others] = MOMENTS.map(({ label }) => label);
  const order = [wake, ...meals.map((meal) => meal.name), ...others];
  // Un posto che non c'è più (un pasto rinominato dopo la spunta) va in fondo.
  const rank = (place: string) => (order.indexOf(place) + order.length + 1) % (order.length + 1);
  const groups = new Map<string, DayDose[]>();
  for (const dose of doses.sort((a, b) => a.name.localeCompare(b.name))) {
    groups.set(dose.place, [...(groups.get(dose.place) ?? []), dose]);
  }
  return [...groups]
    .map(([place, list]) => ({ place, doses: list }))
    .sort((a, b) => rank(a.place) - rank(b.place) || a.place.localeCompare(b.place));
}

export interface DaySummary {
  total: number;
  taken: number;
  skipped: number;
  /** Ancora da segnare. */
  open: number;
  text: string;
  /** Il pulsante della spunta unica; null se non c'è niente da segnare. */
  action: 'Tutti presi' | 'Segna gli altri' | null;
}

/** La riga di Oggi. `future`: i giorni a venire si guardano ma non si segnano. */
export function daySummary(groups: readonly DayGroup[], future: boolean): DaySummary {
  const all = groups.flatMap((group) => group.doses);
  const count = (status: IntakeStatus | null) =>
    all.filter((dose) => dose.status === status).length;
  const total = all.length;
  const taken = count('taken');
  const skipped = count('skipped');
  const open = count(null);
  const text =
    total === 0
      ? 'Nessuno previsto'
      : open === total
        ? `${total} ${total === 1 ? 'previsto' : 'previsti'}`
        : `${taken} di ${total} ${total === 1 ? 'preso' : 'presi'}`;
  const action = open === 0 || future ? null : skipped > 0 ? 'Segna gli altri' : 'Tutti presi';
  return { total, taken, skipped, open, text, action };
}

/** Un tocco: non segnata → presa → non presa → presa. */
export function nextStatus(status: IntakeStatus | null): IntakeStatus {
  return status === 'taken' ? 'skipped' : 'taken';
}

export function unitName(unit: string, dose: number): string {
  const found = DOSE_UNITS.find(({ key }) => key === unit);
  if (found === undefined) return unit;
  // "1,5 capsule", "0,5 capsule": al singolare solo l'uno.
  return dose === 1 ? found.one : found.many;
}

/** Fino a due decimali, senza zeri in fondo: "2,5". */
export function doseNumber(dose: number): string {
  const text = formatNumber(dose, 2);
  return text.includes(',') ? text.replace(/,?0+$/, '') : text;
}

export function doseText(dose: number, unit: string): string {
  return `${doseNumber(dose)} ${unitName(unit, dose)}`;
}

/** Una dose scritta a mano, con virgola o punto; null se non è un numero maggiore di zero. */
export function parseDose(text: string): number | null {
  const clean = text.trim().replace(',', '.');
  if (!/^\d{1,5}(\.\d{1,2})?$/.test(clean)) return null;
  const value = Number(clean);
  return value > 0 ? value : null;
}

const listText = (items: readonly string[]) =>
  items.length < 2 ? (items[0] ?? '') : `${items.slice(0, -1).join(', ')} e ${items.at(-1)}`;

/** "Ogni giorno", "Lunedì e giovedì", "Solo Allenamento"; i tipi eliminati non contano. */
export function daysText(rule: DayRule, types: readonly { id: string; name: string }[]): string {
  if (rule.kind === 'all') return 'Ogni giorno';
  if (rule.kind === 'week') {
    const days = [...new Set(rule.days)].sort((a, b) => a - b);
    if (days.length === 7) return 'Ogni giorno';
    if (days.length === 0) return 'Nessun giorno scelto';
    const text = listText(days.map((day) => (WEEKDAYS[day] ?? '').toLowerCase()));
    return text.charAt(0).toUpperCase() + text.slice(1);
  }
  const names = types.filter((type) => rule.ids.includes(type.id)).map((type) => type.name);
  return names.length === 0 ? 'Nessun giorno scelto' : `Solo ${listText(names)}`;
}

/** "31 gennaio", con l'anno solo se non è quello di oggi. */
export function shortDate(date: string, today: string): string {
  const { day, month } = dayAndMonth(date);
  return `${day} ${month}${date.slice(0, 4) === today.slice(0, 4) ? '' : ` ${date.slice(0, 4)}`}`;
}

/** Da quando a quando, per la pagina: "sempre", "fino al 31 gennaio 2027", "Sospeso". */
export function periodText(schedule: Schedule, today: string): string {
  const version = lastChoice(schedule);
  if (version === null) return 'Aggiorna l’app per leggere il programma';
  const { from, to } = version;
  switch (supplementState(schedule, today)) {
    case 'active':
      return to === null ? 'sempre' : `fino al ${shortDate(to, today)}`;
    case 'upcoming':
      return to === null
        ? `dal ${shortDate(from, today)}`
        : `dal ${shortDate(from, today)} al ${shortDate(to, today)}`;
    case 'stopped':
      return to === null || to < from ? 'Sospeso' : `Ultimo giorno: ${shortDate(to, today)}`;
  }
}

/** Se tra i posti o i tipi scelti ce n'è qualcuno che non c'è più. */
export function scheduleGaps(
  { days, times }: Intake,
  meals: readonly { id: string }[],
  types: readonly { id: string }[],
): { places: boolean; days: boolean } {
  const gone = (list: readonly { id: string }[], id: string | null) =>
    !list.some((item) => item.id === id);
  return {
    places: times.some((time) => time.moment === 'meal' && gone(meals, time.meal)),
    days: days.kind === 'types' && days.ids.some((id) => gone(types, id)),
  };
}

export const DAY_TYPE_GONE = 'Un tipo di giornata scelto non c’è più: controlla i giorni e salva.';
export const MEAL_GONE = 'Un pasto scelto non c’è più: controlla quando e salva.';

/** Ciò che la pagina segnala, invece di far sparire una dose in silenzio. */
export function scheduleWarning(
  version: Intake,
  meals: readonly { id: string }[],
  types: readonly { id: string }[],
): string | null {
  const gaps = scheduleGaps(version, meals, types);
  return gaps.days ? DAY_TYPE_GONE : gaps.places ? MEAL_GONE : null;
}
