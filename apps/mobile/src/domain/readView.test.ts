import { describe, expect, it } from 'vitest';

import { isWaiting, type ReadState, readView } from './readView';

const TODAY = '2026-12-23';
const YESTERDAY = '2026-12-22';
const EARLIER = '2026-12-21';

const state = (change: Partial<ReadState> = {}): ReadState => ({
  wanted: TODAY,
  loaded: undefined,
  failed: undefined,
  retrying: false,
  ...change,
});

describe('readView', () => {
  it('prima della prima lettura non mostra niente, poi le parole se l’attesa è lunga', () => {
    expect(readView(state(), false)).toBe('blank');
    expect(readView(state(), true)).toBe('waiting');
  });

  it('mostra i dati solo se sono quelli chiesti', () => {
    expect(readView(state({ loaded: TODAY }), false)).toBe('data');
    expect(readView(state({ loaded: TODAY }), true)).toBe('data');
  });

  it('cambiando giorno lascia quello di prima, ma non oltre l’attesa breve', () => {
    const moving = state({ wanted: YESTERDAY, loaded: TODAY });
    expect(readView(moving, false)).toBe('previous');
    expect(readView(moving, true)).toBe('waiting');
  });

  it('dice l’errore se i dati in vista non sono del giorno chiesto', () => {
    expect(readView(state({ failed: TODAY }), false)).toBe('error');
    expect(readView(state({ wanted: YESTERDAY, loaded: TODAY, failed: YESTERDAY }), false)).toBe(
      'error',
    );
  });

  it('a lettura finita male non dice più che si sta leggendo', () => {
    expect(readView(state({ failed: TODAY }), true)).toBe('error');
  });

  it('una rilettura fallita dello stesso giorno lascia i suoi dati', () => {
    expect(readView(state({ loaded: TODAY, failed: TODAY }), false)).toBe('data');
  });

  it('tornando al giorno già letto dopo un errore mostra i suoi dati', () => {
    expect(readView(state({ loaded: TODAY, failed: YESTERDAY }), false)).toBe('data');
  });

  it('dopo un errore non fa riapparire i dati di un altro giorno', () => {
    const moving = state({ wanted: EARLIER, loaded: TODAY, failed: YESTERDAY });
    expect(readView(moving, false)).toBe('error');
    expect(readView(moving, true)).toBe('waiting');
  });

  it('una vecchia rilettura fallita dei dati in vista non diventa l’errore di un altro giorno', () => {
    const moving = state({ wanted: YESTERDAY, loaded: TODAY, failed: TODAY });
    expect(readView(moving, false)).toBe('previous');
  });

  it('con "Riprova" l’errore resta, poi lascia il posto alle parole', () => {
    const retry = state({ failed: TODAY, retrying: true });
    expect(readView(retry, false)).toBe('error');
    expect(readView(retry, true)).toBe('waiting');
  });
});

describe('isWaiting', () => {
  it('aspetta finché la lettura chiesta non riesce o fallisce', () => {
    expect(isWaiting(state())).toBe(true);
    expect(isWaiting(state({ wanted: YESTERDAY, loaded: TODAY }))).toBe(true);
    expect(isWaiting(state({ loaded: TODAY }))).toBe(false);
    expect(isWaiting(state({ failed: TODAY }))).toBe(false);
  });

  it('dopo un errore aspetta di nuovo con "Riprova" o cambiando giorno', () => {
    expect(isWaiting(state({ failed: TODAY, retrying: true }))).toBe(true);
    expect(isWaiting(state({ wanted: YESTERDAY, failed: TODAY }))).toBe(true);
  });

  it('rileggere i dati già in vista non è un’attesa', () => {
    expect(isWaiting(state({ loaded: TODAY, retrying: true }))).toBe(false);
  });
});
