import { describe, expect, it } from 'vitest';

import {
  UNDO_NOTICE_MS,
  type UndoableRow,
  undoDecision,
  undoNotice,
  undoNoticeMs,
  undoRefusal,
} from './undoNotice';

const DAY = '2026-12-23';
const ids = (count: number) => Array.from({ length: count }, (_, index) => `id-${index}`);

describe('il testo dell’avviso', () => {
  it('una rimozione dice il pasto, e "Annulla" dice che cosa annulla', () => {
    expect(undoNotice(DAY, { kind: 'removed', meal: 'Pranzo', ids: ids(1) })).toEqual({
      day: DAY,
      text: 'Alimento rimosso da Pranzo',
      undoLabel: 'Annulla: alimento rimosso da Pranzo',
      undo: { kind: 'restore', ids: ['id-0'] },
    });
  });

  it('"Conferma tutto" dice quanti alimenti, al singolare e al plurale', () => {
    const text = (count: number) =>
      undoNotice(DAY, { kind: 'confirmed', meal: 'Cena', ids: ids(count) })?.text;
    expect(text(1)).toBe('Alimento registrato a Cena');
    expect(text(3)).toBe('3 alimenti registrati a Cena');
  });

  it('la copia in un pasto, di uno o di più alimenti', () => {
    const text = (count: number) =>
      undoNotice(DAY, { kind: 'copied', meal: 'Pranzo', ids: ids(count) })?.text;
    expect(text(1)).toBe('Alimento copiato in Pranzo');
    expect(text(2)).toBe('2 alimenti copiati in Pranzo');
  });

  it('uno spostamento dice dove è finito, e si annulla riportandolo al pasto di prima', () => {
    expect(
      undoNotice(DAY, { kind: 'moved', meal: 'Cena', ids: ids(1), from: 'pranzo', to: 'cena' }),
    ).toEqual({
      day: DAY,
      text: 'Alimento spostato a Cena',
      undoLabel: 'Annulla: alimento spostato a Cena',
      undo: { kind: 'move', ids: ['id-0'], back: 'pranzo', now: 'cena' },
    });
  });

  it('gli alimenti presi da un altro giorno, dal menù di "Aggiungi"', () => {
    const notice = (count: number) =>
      undoNotice(DAY, { kind: 'added', meal: 'Pranzo', ids: ids(count) });
    expect(notice(3)?.text).toBe('3 alimenti aggiunti a Pranzo');
    expect(notice(1)?.text).toBe('Alimento aggiunto a Pranzo');
    expect(notice(3)?.undo).toEqual({ kind: 'remove', ids: ['id-0', 'id-1', 'id-2'] });
  });

  it('la giornata copiata dice anche gli alimenti esclusi, se ce ne sono', () => {
    const text = (count: number, skipped: number) =>
      undoNotice(DAY, { kind: 'copiedDay', skipped, ids: ids(count) })?.text;
    expect(text(14, 2)).toBe('Giornata copiata: 14 alimenti, 2 di pasti archiviati esclusi');
    expect(text(1, 1)).toBe('Giornata copiata: 1 alimento, 1 di pasti archiviati escluso');
    expect(text(14, 0)).toBe('Giornata copiata: 14 alimenti');
  });

  it('"Annulla" si legge con le stesse parole, anche quando iniziano con un numero', () => {
    const label = undoNotice(DAY, { kind: 'confirmed', meal: 'Cena', ids: ids(2) })?.undoLabel;
    expect(label).toBe('Annulla: 2 alimenti registrati a Cena');
  });

  it('senza niente di scritto non c’è avviso', () => {
    expect(undoNotice(DAY, { kind: 'copiedDay', skipped: 2, ids: [] })).toBeNull();
  });
});

describe('che cosa si annulla', () => {
  it('ciò che è stato rimosso torna, ciò che è stato aggiunto si toglie: solo quegli id', () => {
    const undo = (kind: 'removed' | 'confirmed' | 'copied') =>
      undoNotice(DAY, { kind, meal: 'Cena', ids: ids(2) })?.undo;
    expect(undo('removed')).toEqual({ kind: 'restore', ids: ids(2) });
    expect(undo('confirmed')).toEqual({ kind: 'remove', ids: ids(2) });
    expect(undo('copied')).toEqual({ kind: 'remove', ids: ids(2) });
    expect(undoNotice(DAY, { kind: 'copiedDay', skipped: 0, ids: ids(2) })?.undo).toEqual({
      kind: 'remove',
      ids: ids(2),
    });
  });

  const row = (id: string, changes: Partial<UndoableRow> = {}): UndoableRow => ({
    id,
    mealSlotId: 'cena',
    removed: false,
    edited: false,
    mealGone: false,
    reconfirmed: false,
    ...changes,
  });
  const REMOVE = { kind: 'remove', ids: ['a', 'b'] } as const;
  const RESTORE = { kind: 'restore', ids: ['a'] } as const;

  it('un’aggiunta: si tolgono le voci intatte, una già tolta va bene così', () => {
    expect(undoDecision(REMOVE, [row('a'), row('b')])).toEqual({ kind: 'write', ids: ['a', 'b'] });
    expect(undoDecision(REMOVE, [row('a', { removed: true, edited: true }), row('b')])).toEqual({
      kind: 'write',
      ids: ['b'],
    });
    expect(undoDecision(REMOVE, [row('b')])).toEqual({ kind: 'write', ids: ['b'] });
  });

  it('un’aggiunta con una voce modificata nel frattempo non si annulla, nemmeno in parte', () => {
    expect(undoDecision(REMOVE, [row('a'), row('b', { edited: true })])).toEqual({
      kind: 'refused',
      reason: 'edited',
    });
  });

  it('una rimozione: la voce torna, o è già tornata', () => {
    const removed = { removed: true, edited: true };
    expect(undoDecision(RESTORE, [row('a', removed)])).toEqual({ kind: 'write', ids: ['a'] });
    expect(undoDecision(RESTORE, [row('a', { edited: true })])).toEqual({ kind: 'write', ids: [] });
  });

  it('una rimozione non si annulla se la voce del piano è riconfermata, o senza voce o pasto', () => {
    const refused = (rows: UndoableRow[]) => {
      const decision = undoDecision(RESTORE, rows);
      return decision.kind === 'refused' ? decision.reason : null;
    };
    expect(refused([row('a', { removed: true, reconfirmed: true })])).toBe('reconfirmed');
    expect(refused([row('a', { removed: true, mealGone: true })])).toBe('mealGone');
    expect(refused([])).toBe('entryGone');
  });

  describe('uno spostamento', () => {
    const MOVE = { kind: 'move', ids: ['a'], back: 'pranzo', now: 'cena' } as const;
    const refused = (rows: UndoableRow[]) => {
      const decision = undoDecision(MOVE, rows);
      return decision.kind === 'refused' ? decision.reason : null;
    };

    it('la voce torna al pasto di prima, anche se intanto è cambiata la quantità', () => {
      expect(undoDecision(MOVE, [row('a', { edited: true })])).toEqual({ kind: 'write', ids: ['a'] });
    });

    it('se è già tornata lì non c’è niente da scrivere', () => {
      expect(undoDecision(MOVE, [row('a', { mealSlotId: 'pranzo', mealGone: true })])).toEqual({
        kind: 'write',
        ids: [],
      });
    });

    it('non si annulla se la voce non c’è più, è in un terzo pasto o il pasto di prima è eliminato', () => {
      expect(refused([])).toBe('entryGone');
      expect(refused([row('a', { removed: true })])).toBe('entryGone');
      expect(refused([row('a', { mealSlotId: 'merenda' })])).toBe('movedAgain');
      expect(refused([row('a', { mealGone: true })])).toBe('mealGone');
    });
  });

  it('ogni rifiuto ha la sua causa', () => {
    const reasons = ['edited', 'reconfirmed', 'mealGone', 'entryGone', 'movedAgain'] as const;
    const texts = reasons.map(undoRefusal);
    expect(new Set(texts).size).toBe(reasons.length);
    expect(undoRefusal('reconfirmed')).toBe('L’alimento previsto è già stato confermato.');
  });
});

describe('quanto resta', () => {
  it('sei secondi, o di più se lo chiedono le impostazioni di accessibilità', () => {
    expect(UNDO_NOTICE_MS).toBe(6000);
    expect(undoNoticeMs({ screenReader: false, recommendedMs: 6000 })).toBe(6000);
    expect(undoNoticeMs({ screenReader: false, recommendedMs: 30_000 })).toBe(30_000);
    expect(undoNoticeMs({ screenReader: false, recommendedMs: 0 })).toBe(6000);
  });

  it('con il lettore dello schermo resta fino all’azione successiva', () => {
    expect(undoNoticeMs({ screenReader: true, recommendedMs: 6000 })).toBeNull();
  });
});
