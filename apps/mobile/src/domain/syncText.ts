/**
 * Testi della sincronizzazione (RNF-03, spec 6.13): la riga "Sincronizzazione" del Profilo,
 * il dettaglio, le modifiche rifiutate e l'avviso all'uscita. Brevi, come in `docs/design.md`.
 */

import { formatTime } from './format';

/** Quanto serve dello stato della sync per descriverlo (`SyncState` di `syncScheduler`). */
export interface SyncView {
  phase: 'idle' | 'running';
  lastSuccessAt: string | null;
  pending: number;
  rejected: number;
  lastFailure: string | null;
}

const changes = (count: number, one: string, many: string) =>
  `${count} ${count === 1 ? one : many}`;

const twoDigits = (value: number) => String(value).padStart(2, '0');

const sameDay = (a: Date, b: Date) =>
  a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();

/** Fermate che un nuovo tentativo non risolve: dicono cosa aspetta la sync. */
const STOPS: Readonly<Record<string, string>> = {
  consent: 'Ferma: manca il consenso',
  upgrade: 'Aggiorna l’app per sincronizzare',
  unauthorized: 'Ferma: accesso da rinnovare',
  gone: 'Account eliminato',
};

/**
 * La riga del Profilo. Prima un giro fallito (una fermata, o "riprovo tra poco" se si
 * riprova da solo), poi le modifiche rifiutate (vogliono l'utente), poi quelle da inviare,
 * poi l'ultimo giro riuscito.
 */
export function describeSync(view: SyncView, now: Date): string {
  if (view.lastFailure !== null) {
    return STOPS[view.lastFailure] ?? 'Non riuscita, riprovo tra poco';
  }
  if (view.rejected > 0) {
    return changes(view.rejected, 'modifica non accettata', 'modifiche non accettate') + ' dal server';
  }
  if (view.pending > 0) return `${changes(view.pending, 'modifica', 'modifiche')} da inviare`;
  if (view.lastSuccessAt === null) {
    return view.phase === 'running' ? 'Sincronizzo…' : 'Non ancora sincronizzato';
  }
  const at = new Date(view.lastSuccessAt);
  const day = sameDay(at, now) ? '' : `${twoDigits(at.getDate())}/${twoDigits(at.getMonth() + 1)} `;
  return `Tutto salvato · ${day}${formatTime(at)}`;
}

const FAILURES: Readonly<Record<string, string>> = {
  offline: 'Il server non risponde o sei offline. Riprovo da solo.',
  server: 'Il server ha avuto un problema. Riprovo da solo.',
  invalid: 'Il server ha risposto in modo inatteso. Riprovo da solo.',
  upgrade: 'Questa versione dell’app è troppo vecchia: aggiornala per sincronizzare.',
  consent: 'Il server non ha il tuo consenso ai dati di salute: la sincronizzazione è ferma.',
  unauthorized: 'La sessione va rinnovata: riprovo appena torni in rete.',
  gone: 'Il tuo account è stato eliminato.',
};

/** Perché l'ultimo giro non è riuscito, per il dettaglio. */
export function failureDetail(reason: string): string {
  return FAILURES[reason] ?? FAILURES.server!;
}

const TABLES: Readonly<Record<string, string>> = {
  meal_slot: 'Pasto',
  day_type: 'Tipo di giornata',
  day_type_target: 'Target del tipo di giornata',
  day_plan: 'Piano della giornata',
  day_type_water: 'Acqua del tipo di giornata',
  plan_item: 'Voce del piano',
  diary_entry: 'Voce di diario',
  food: 'Alimento',
  favorite_food: 'Preferito',
  recipe: 'Ricetta',
  recipe_item: 'Ingrediente di una ricetta',
  saved_meal: 'Pasto salvato',
  saved_meal_item: 'Voce di un pasto salvato',
  water_entry: 'Acqua',
  weight_entry: 'Peso',
  user_setting: 'Impostazione',
  consent_record: 'Consenso',
};

/** Il nome in italiano di una tabella sincronizzata. */
export function tableLabel(table: string): string {
  return TABLES[table] ?? 'Dato';
}

const REASONS: Readonly<Record<string, string>> = {
  'unique:meal_slot_name_once': 'C’è già un pasto con questo nome.',
  clock_ahead: 'L’ora del telefono è avanti: controlla data e ora.',
  food_not_allowed: 'L’alimento usato non è disponibile sul server.',
  consent_append_only: 'Un consenso già registrato non si può cambiare.',
  wrong_user: 'Appartiene a un altro account.',
  too_large: 'È troppo grande per essere inviata.',
  invalid: 'Il server non riconosce i dati.',
};

/** Il motivo di un rifiuto del server (`last_error`), in italiano. */
export function rejectionReason(reason: string): string {
  const known = REASONS[reason];
  if (known) return known;
  if (reason.startsWith('unique:')) return 'Sul server c’è già un dato uguale.';
  return 'Il server non l’ha accettata.';
}

/** Testo per chi esce cancellando i dati con modifiche non ancora sul server. */
export function unsentChangesMessage(count: number): string {
  return count === 1
    ? '1 modifica non è ancora sul server. Se esci adesso la perdi.'
    : `${count} modifiche non sono ancora sul server. Se esci adesso le perdi.`;
}

/** L'avviso di "Esci e cancella i dati" con modifiche non inviate (`unsentChangesMessage`). */
export const UNSENT_PROMPT = {
  title: 'Modifiche non inviate',
  retry: 'Riprova',
  leave: 'Esci lo stesso',
  stay: 'Annulla',
} as const;
