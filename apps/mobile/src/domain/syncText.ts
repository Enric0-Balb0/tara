/**
 * Testi della sincronizzazione (RNF-03, spec 6.13): la riga "Sincronizzazione" di Impostazioni,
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
  consent: 'Sospesa: consenso mancante',
  upgrade: 'Aggiorna l’app per sincronizzare',
  unauthorized: 'Sospesa: accesso da rinnovare',
  gone: 'Account eliminato',
};

/**
 * La riga di Impostazioni. Prima un giro fallito (una fermata, o "riprovo tra poco" se si
 * riprova da solo), poi le modifiche rifiutate (vogliono l'utente), poi quelle da inviare,
 * poi l'ultimo giro riuscito.
 */
export function describeSync(view: SyncView, now: Date): string {
  if (view.lastFailure !== null) {
    return STOPS[view.lastFailure] ?? 'Non riuscita, nuovo tentativo a breve';
  }
  if (view.rejected > 0) {
    return changes(view.rejected, 'modifica non accettata', 'modifiche non accettate') + ' dal server';
  }
  if (view.pending > 0) return `${changes(view.pending, 'modifica', 'modifiche')} da inviare`;
  if (view.lastSuccessAt === null) {
    return view.phase === 'running' ? 'Sincronizzazione in corso…' : 'Dati non ancora sincronizzati';
  }
  const at = new Date(view.lastSuccessAt);
  const day = sameDay(at, now) ? '' : `${twoDigits(at.getDate())}/${twoDigits(at.getMonth() + 1)} `;
  return `Dati aggiornati · ${day}${formatTime(at)}`;
}

const FAILURES: Readonly<Record<string, string>> = {
  offline: 'Server non raggiungibile o connessione assente. Nuovo tentativo automatico.',
  server: 'Errore del server. Nuovo tentativo automatico.',
  invalid: 'Risposta del server non valida. Nuovo tentativo automatico.',
  upgrade: 'Versione dell’app non più supportata. Aggiorna l’app per sincronizzare.',
  consent: 'Il consenso ai dati di salute non risulta sul server: la sincronizzazione è sospesa.',
  unauthorized: 'Sessione da rinnovare. Nuovo tentativo automatico al ritorno della connessione.',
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
  day_plan: 'Tipo di giornata assegnato',
  day_type_water: 'Target di acqua del tipo di giornata',
  plan_item: 'Alimento del piano',
  diary_entry: 'Registrazione del diario',
  food: 'Alimento',
  favorite_food: 'Preferito',
  recipe: 'Ricetta',
  recipe_item: 'Ingrediente di una ricetta',
  saved_meal: 'Pasto salvato',
  saved_meal_item: 'Alimento di un pasto salvato',
  water_entry: 'Acqua',
  weight_entry: 'Pesata',
  supplement: 'Integratore',
  supplement_intake: 'Assunzione di un integratore',
  user_setting: 'Impostazione',
  consent_record: 'Consenso',
};

/** Il nome in italiano di una tabella sincronizzata. */
export function tableLabel(table: string): string {
  return TABLES[table] ?? 'Dato';
}

const REASONS: Readonly<Record<string, string>> = {
  'unique:meal_slot_name_once': 'Esiste già un pasto con questo nome.',
  clock_ahead: 'L’ora del dispositivo è avanti. Controlla data e ora.',
  food_not_allowed: 'L’alimento usato non è disponibile sul server.',
  consent_append_only: 'Un consenso già registrato non si può cambiare.',
  wrong_user: 'Il dato appartiene a un altro account.',
  too_large: 'La modifica supera la dimensione massima consentita.',
  invalid: 'Dati non riconosciuti dal server.',
};

/** Il motivo di un rifiuto del server (`last_error`), in italiano. */
export function rejectionReason(reason: string): string {
  const known = REASONS[reason];
  if (known) return known;
  if (reason.startsWith('unique:')) return 'Sul server esiste già un dato uguale.';
  return 'Modifica non accettata dal server.';
}

/** Testo per chi esce cancellando i dati con modifiche non ancora sul server. */
export function unsentChangesMessage(count: number): string {
  return count === 1
    ? '1 modifica non è ancora sul server. Uscendo ora andrà persa.'
    : `${count} modifiche non sono ancora sul server. Uscendo ora andranno perse.`;
}

/** L'avviso di "Esci e cancella i dati" con modifiche non inviate (`unsentChangesMessage`). */
export const UNSENT_PROMPT = {
  title: 'Modifiche non inviate',
  retry: 'Riprova',
  leave: 'Esci comunque',
  stay: 'Annulla',
} as const;
