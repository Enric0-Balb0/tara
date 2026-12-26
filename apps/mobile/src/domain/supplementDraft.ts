/**
 * La scheda di un integratore mentre si compila (RF-80, RF-81): i testi dei campi, che cosa manca
 * per salvare, e le righe con cui la pagina lo riassume. Nessuna dose arriva da qui.
 */

import { type LabelValues, LABEL_VALUES, parseLabelAmount } from './supplementKinds';
import {
  type DayRule,
  daysText,
  doseNumber,
  doseText,
  type DoseTime,
  lastChoice,
  MOMENTS,
  parseDose,
  periodText,
  placeName,
  type Schedule,
  scheduleWarning,
  startIsOpen,
  supplementState,
} from './supplements';

type Named = { id: string; name: string };
export type Place = Pick<DoseTime, 'moment' | 'meal'>;

export interface SupplementDraft {
  name: string;
  brand: string;
  kind: string | null;
  note: string;
  dose: string;
  unit: string;
  /** Le chiavi di `placeKey`. */
  places: readonly string[];
  daysMode: DayRule['kind'];
  week: readonly number[];
  types: readonly string[];
  start: string;
  /** L'ultimo giorno; null = sempre. */
  end: string | null;
  /** Per quante unità di dose valgono i valori dell'etichetta. */
  per: string;
  values: Readonly<Record<string, string>>;
}

/** Un posto come chiave: "bedtime", "meal:<id>". */
export function placeKey({ moment, meal }: Place): string {
  return moment === 'meal' ? `meal:${meal ?? ''}` : moment;
}

export interface PlaceOption {
  key: string;
  label: string;
  place: Place;
}

/** I posti tra cui scegliere, nell'ordine della giornata: risveglio, pasti, poi gli altri. */
export function placeOptions(meals: readonly Named[]): PlaceOption[] {
  const [wake, ...others] = MOMENTS.map(({ key, label }) => ({
    key: key as string,
    label,
    place: { moment: key, meal: null } as Place,
  }));
  const slots = meals.map(({ id, name }) => {
    const place: Place = { moment: 'meal', meal: id };
    return { key: placeKey(place), label: name, place };
  });
  return [wake!, ...slots, ...others];
}

/** Un integratore già salvato, per quanto serve alla scheda e alla pagina. */
export interface SavedSupplement {
  name: string;
  brand: string | null;
  kind: string | null;
  note: string | null;
  schedule: Schedule;
  labelValues: LabelValues | null;
}

/** La scheda vuota: solo nome, tipo e forma, mai una dose. */
export function newDraft(
  start: { name: string; brand: string; kind: string | null; unit: string },
  today: string,
): SupplementDraft {
  return {
    ...start,
    note: '',
    dose: '',
    places: [],
    daysMode: 'all',
    week: [],
    types: [],
    start: today,
    end: null,
    per: '1',
    values: {},
  };
}

/** La scheda di uno salvato. Pasti e tipi che non ci sono più si tolgono: vanno scelti di nuovo. */
export function draftOf(
  saved: SavedSupplement,
  today: string,
  meals: readonly Named[],
  types: readonly Named[],
): SupplementDraft {
  const { name, brand, kind, note, schedule, labelValues } = saved;
  const empty = newDraft({ name, brand: brand ?? '', kind, unit: 'capsule' }, today);
  const labels = labelValues && {
    per: doseNumber(labelValues.per),
    values: Object.fromEntries(
      Object.entries(labelValues.values).map(([code, amount]) => [
        code,
        String(amount).replace('.', ','),
      ]),
    ),
  };
  const draft = { ...empty, note: note ?? '', ...labels };
  const version = lastChoice(schedule);
  if (version === null) return draft;
  const options = new Set(placeOptions(meals).map((option) => option.key));
  const { days } = version;
  return {
    ...draft,
    dose: doseNumber(version.dose),
    unit: version.unit,
    places: version.times.map(placeKey).filter((key) => options.has(key)),
    daysMode: days.kind,
    week: days.kind === 'week' ? days.days : [],
    types: days.kind === 'types' ? days.ids.filter((id) => types.some((t) => t.id === id)) : [],
    start: version.from,
    end: version.to,
  };
}

/** Due schede con la stessa chiave dicono la stessa cosa: l'ordine dei tocchi non conta. */
export const draftKey = ({ places, week, types, values, ...rest }: SupplementDraft): string =>
  JSON.stringify([
    [...places].sort(),
    [...week].sort(),
    [...types].sort(),
    Object.entries(values)
      .filter(([, text]) => text.trim() !== '')
      .sort(([a], [b]) => a.localeCompare(b)),
    Object.entries(rest).sort(([a], [b]) => a.localeCompare(b)),
  ]);

export interface CheckedDraft {
  name: string;
  brand: string | null;
  kind: string | null;
  note: string | null;
  labelValues: LabelValues | null;
  dose: number;
  unit: string;
  places: Place[];
  days: DayRule;
  start: string;
  end: string | null;
}

export type DraftField = 'name' | 'dose' | 'places' | 'days' | 'end' | 'values';

export type DraftCheck =
  { ok: true; value: CheckedDraft } | { ok: false; field: DraftField; message: string };

const refuse = (field: DraftField, message: string): DraftCheck => ({ ok: false, field, message });

/**
 * Che cosa si salva, o il primo problema nell'ordine dei campi. `earliestEnd` è il primo giorno
 * accettato come fine: una fine già passata va bene solo se era così (integratore sospeso).
 */
export function checkDraft(
  draft: SupplementDraft,
  meals: readonly Named[],
  savedEnd: string | null,
  earliestEnd: string,
): DraftCheck {
  const name = draft.name.trim();
  if (name === '') return refuse('name', 'Scrivi il nome.');
  const dose = parseDose(draft.dose);
  if (dose === null) {
    return refuse(
      'dose',
      draft.dose.trim() === ''
        ? 'Scrivi la dose.'
        : 'La dose è un numero maggiore di zero, con al massimo due decimali.',
    );
  }
  const places = placeOptions(meals)
    .filter((option) => draft.places.includes(option.key))
    .map((option) => option.place);
  if (places.length === 0) return refuse('places', 'Scegli almeno un momento.');
  const chosen = draft.daysMode === 'week' ? draft.week : draft.types;
  if (draft.daysMode !== 'all' && chosen.length === 0) {
    return refuse('days', 'Scegli almeno un giorno.');
  }
  const { end } = draft;
  const earliest = draft.start > earliestEnd ? draft.start : earliestEnd;
  if (end !== null && end !== savedEnd && end < earliest) {
    return refuse('end', 'L’ultimo giorno deve venire dopo l’inizio e non essere passato.');
  }
  const values: Record<string, number> = {};
  for (const { code, label } of LABEL_VALUES) {
    const amount = parseLabelAmount(draft.values[code] ?? '');
    if (amount === undefined) return refuse('values', `Controlla il valore di ${label}.`);
    if (amount !== null) values[code] = amount;
  }
  const hasValues = Object.keys(values).length > 0;
  const per = parseDose(draft.per);
  if (hasValues && per === null) {
    return refuse('values', 'Scrivi per quante unità valgono i valori.');
  }
  return {
    ok: true,
    value: {
      name,
      brand: draft.brand.trim() || null,
      kind: draft.kind,
      note: draft.note.trim() || null,
      labelValues: hasValues ? { per: per!, values } : null,
      dose,
      unit: draft.unit,
      places,
      days:
        draft.daysMode === 'week'
          ? { kind: 'week', days: [...draft.week].sort((a, b) => a - b) }
          : draft.daysMode === 'types'
            ? { kind: 'types', ids: draft.types }
            : { kind: 'all' },
      start: draft.start,
      end,
    },
  };
}

/** Aggiunge o toglie una scelta da un gruppo dove se ne possono fare più d'una. */
export function toggled<T>(list: readonly T[], item: T): T[] {
  return list.includes(item) ? list.filter((other) => other !== item) : [...list, item];
}

export interface SupplementLines {
  /** "2 capsule · Colazione, Cena". */
  dose: string;
  /** "Ogni giorno, fino al 31 gennaio 2027", o solo "Sospeso". */
  when: string;
  warning: string | null;
  stopped: boolean;
}

/** Come la pagina racconta un integratore; `today` è il giorno da cui valgono le modifiche. */
export function supplementLines(
  schedule: Schedule,
  today: string,
  meals: readonly Named[],
  types: readonly Named[],
): SupplementLines {
  const version = lastChoice(schedule);
  const period = periodText(schedule, today);
  const stopped = supplementState(schedule, today) === 'stopped';
  if (version === null) return { dose: '', when: period, warning: null, stopped };
  const options = placeOptions(meals);
  const rank = (time: DoseTime) => {
    const index = options.findIndex((option) => option.key === placeKey(time));
    return index < 0 ? options.length : index;
  };
  const places = [...version.times]
    .sort((a, b) => rank(a) - rank(b))
    .map((time) => placeName(time, meals));
  return {
    dose: `${doseText(version.dose, version.unit)} · ${[...new Set(places)].join(', ')}`,
    when: stopped ? period : `${daysText(version.days, types)}, ${period}`,
    // Di uno fermo si dirà quando lo si riprende: adesso non manca niente in Oggi.
    warning: stopped ? null : scheduleWarning(version, meals, types),
    stopped,
  };
}

/** Se nella scheda l'inizio si può ancora spostare. */
export const canMoveStart = (saved: SavedSupplement | null, today: string): boolean =>
  saved === null || startIsOpen(saved.schedule, today);
