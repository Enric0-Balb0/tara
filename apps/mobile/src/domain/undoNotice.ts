/**
 * L'avviso con "Annulla" in Oggi (RF-44): il testo, quanto resta e che cosa si annulla. Non sa
 * quale schermata lo mostra: un gesto nuovo sugli alimenti di un pasto aggiunge un `kind` qui.
 * L'annullamento, per id, è in `src/data/entryUndo.ts`.
 */

/** Il contrario di ciò che si è appena scritto, solo per quelle voci. */
export type EntryUndo =
  | { kind: 'restore'; ids: readonly string[] }
  | { kind: 'remove'; ids: readonly string[] }
  /** Da `now`, il pasto in cui sono state spostate, a `back`, quello di prima. */
  | { kind: 'move'; ids: readonly string[]; back: string; now: string };

/** Participio al singolare e al plurale, e la preposizione prima del nome del pasto. */
const MEAL_ACTIONS = {
  removed: { one: 'rimosso', many: 'rimossi', to: 'da', undo: 'restore' },
  confirmed: { one: 'registrato', many: 'registrati', to: 'a', undo: 'remove' },
  added: { one: 'aggiunto', many: 'aggiunti', to: 'a', undo: 'remove' },
  copied: { one: 'copiato', many: 'copiati', to: 'in', undo: 'remove' },
  moved: { one: 'spostato', many: 'spostati', to: 'a', undo: 'move' },
} as const;

/** Un'azione appena riuscita, con gli id delle voci che ha tolto o creato. */
export type Undoable =
  | {
      kind: Exclude<keyof typeof MEAL_ACTIONS, 'moved'>;
      meal: string;
      ids: readonly string[];
    }
  /** `from` e `to`: gli id dei pasti, di prima e di adesso. */
  | { kind: 'moved'; meal: string; ids: readonly string[]; from: string; to: string }
  /** `skipped`: gli alimenti di pasti archiviati, che la copia lascia fuori. */
  | { kind: 'copiedDay'; skipped: number; ids: readonly string[] };

export interface UndoNotice {
  /** Il giorno delle voci: l'avviso vale solo finché è in vista. */
  day: string;
  text: string;
  /** "Annulla" da solo non direbbe che cosa a chi usa il lettore dello schermo. */
  undoLabel: string;
  undo: EntryUndo;
}

const foods = (count: number) => `${count} ${count === 1 ? 'alimento' : 'alimenti'}`;

function noticeText(action: Undoable): string {
  const count = action.ids.length;
  if (action.kind === 'copiedDay') {
    const { skipped } = action;
    const left =
      skipped > 0
        ? `, ${skipped} di pasti archiviati ${skipped === 1 ? 'escluso' : 'esclusi'}`
        : '';
    return `Giornata copiata: ${foods(count)}${left}`;
  }
  const { one, many, to } = MEAL_ACTIONS[action.kind];
  const what = count === 1 ? `Alimento ${one}` : `${foods(count)} ${many}`;
  return `${what} ${to} ${action.meal}`;
}

function undoOf(action: Undoable): EntryUndo {
  const { ids } = action;
  if (action.kind === 'moved') return { kind: 'move', ids, back: action.from, now: action.to };
  return { kind: action.kind === 'copiedDay' ? 'remove' : MEAL_ACTIONS[action.kind].undo, ids };
}

/** L'avviso di un'azione su `day`; null se non ha scritto niente. */
export function undoNotice(day: string, action: Undoable): UndoNotice | null {
  if (action.ids.length === 0) return null;
  const text = noticeText(action);
  return {
    day,
    text,
    undoLabel: `Annulla: ${text.charAt(0).toLowerCase()}${text.slice(1)}`,
    undo: undoOf(action),
  };
}

/** Una voce da annullare com'è adesso: nel frattempo può averla cambiata un altro telefono. */
export interface UndoableRow {
  id: string;
  mealSlotId: string;
  removed: boolean;
  /** Cambiata dopo essere stata creata. */
  edited: boolean;
  /** Il pasto in cui tornerebbe è stato eliminato: non si vedrebbe. */
  mealGone: boolean;
  /** Un'altra voce conferma già lo stesso alimento del piano quel giorno. */
  reconfirmed: boolean;
}

export type UndoRefusal = 'edited' | 'reconfirmed' | 'mealGone' | 'entryGone' | 'movedAgain';
export type UndoDecision =
  | { kind: 'write'; ids: string[] }
  | { kind: 'refused'; reason: UndoRefusal };

const refused = (reason: UndoRefusal): UndoDecision => ({ kind: 'refused', reason });

/**
 * Che cosa scrivere per annullare, tutto o niente. Una voce che è già come la vuole
 * l'annullamento non si tocca; una modificata dopo l'aggiunta non si butta, una spostata torna
 * anche se intanto è cambiata la quantità, che resta quella nuova.
 */
export function undoDecision(undo: EntryUndo, rows: readonly UndoableRow[]): UndoDecision {
  if (undo.kind === 'remove') {
    const present = rows.filter((row) => !row.removed);
    if (present.some((row) => row.edited)) return refused('edited');
    return { kind: 'write', ids: present.map((row) => row.id) };
  }
  if (rows.length < undo.ids.length) return refused('entryGone');
  if (undo.kind === 'move') {
    if (rows.some((row) => row.removed)) return refused('entryGone');
    const away = rows.filter((row) => row.mealSlotId !== undo.back);
    if (away.some((row) => row.mealSlotId !== undo.now)) return refused('movedAgain');
    if (away.some((row) => row.mealGone)) return refused('mealGone');
    return { kind: 'write', ids: away.map((row) => row.id) };
  }
  const missing = rows.filter((row) => row.removed);
  if (missing.some((row) => row.mealGone)) return refused('mealGone');
  if (missing.some((row) => row.reconfirmed)) return refused('reconfirmed');
  return { kind: 'write', ids: missing.map((row) => row.id) };
}

const REFUSALS: Readonly<Record<UndoRefusal, string>> = {
  edited: 'Alcuni alimenti sono stati modificati nel frattempo. Nessun alimento rimosso.',
  reconfirmed: 'L’alimento previsto è già stato confermato.',
  mealGone: 'Il pasto non è più disponibile.',
  entryGone: 'L’alimento non è più disponibile.',
  movedAgain: 'L’alimento è stato spostato di nuovo.',
};

/** Perché non si è annullato, sotto il titolo "Impossibile annullare la modifica". */
export function undoRefusal(reason: UndoRefusal): string {
  return REFUSALS[reason];
}

export const UNDO_NOTICE_MS = 6000;

/**
 * Per quanto resta l'avviso; null: fino all'azione successiva, con il lettore dello schermo
 * acceso. `recommendedMs` viene dalle impostazioni di accessibilità e può solo allungarlo.
 */
export function undoNoticeMs(settings: {
  screenReader: boolean;
  recommendedMs: number;
}): number | null {
  return settings.screenReader ? null : Math.max(UNDO_NOTICE_MS, settings.recommendedMs);
}
