import { describe, expect, it } from 'vitest';

import { backMenu, closedOffset, enterMenu, revealOffset, toggleMenu } from './rowMenu';

describe('un menù solo per schermata', () => {
  it('la riga apre il suo, la stessa riga lo chiude, un’altra lo sostituisce', () => {
    const open = toggleMenu(null, 'pranzo');
    expect(open).toEqual({ key: 'pranzo', level: null });
    expect(toggleMenu(open, 'pranzo')).toBeNull();
    expect(toggleMenu(open, 'cena')).toEqual({ key: 'cena', level: null });
  });

  it('un’altra riga parte dal primo livello', () => {
    const inside = enterMenu(toggleMenu(null, 'pranzo'), 'days');
    expect(toggleMenu(inside, 'cena')).toEqual({ key: 'cena', level: null });
  });

  it('indietro torna al primo livello, poi chiude', () => {
    const inside = enterMenu(toggleMenu(null, 'pranzo'), 'days');
    expect(inside).toEqual({ key: 'pranzo', level: 'days' });
    const first = backMenu(inside);
    expect(first).toEqual({ key: 'pranzo', level: null });
    expect(backMenu(first)).toBeNull();
    expect(backMenu(null)).toBeNull();
  });

  it('senza menù aperto non c’è un secondo livello', () => {
    expect(enterMenu(null, 'days')).toBeNull();
  });
});

describe('scorrere per mostrare il menù', () => {
  const at = (offset: number, top: number, bottom: number) =>
    revealOffset({ offset, viewport: 500, top, bottom });

  it('se si vede tutto la lista resta ferma', () => {
    expect(at(100, 150, 450)).toBe(100);
    expect(at(100, 100, 600)).toBe(100);
  });

  it('se esce in basso scorre solo di quanto manca', () => {
    expect(at(100, 400, 640)).toBe(140);
  });

  it('se è più alto dello schermo si vede l’inizio', () => {
    expect(at(100, 400, 1000)).toBe(400);
  });

  it('se la riga è finita sopra lo schermo torna fin lì', () => {
    expect(at(300, 200, 400)).toBe(200);
  });

  it('non va mai sopra l’inizio della lista', () => {
    expect(at(0, -20, 300)).toBe(0);
  });
});

describe('chiudere un menù in fondo alla lista', () => {
  const close = (offset: number) =>
    closedOffset({ offset, viewport: 500, content: 1200, removed: 400 });

  it('scorre fino alla nuova fine, se la lista accorciata finisce prima', () => {
    expect(close(600)).toBe(300);
  });

  it('se c’è ancora posto resta ferma', () => {
    expect(close(300)).toBe(300);
    expect(close(120)).toBe(120);
  });

  it('se intanto entrano righe scorre solo di quanto manca, e si vedono', () => {
    // Menù di 300 in fondo a Cena: con margini e posto in più la lista perde 432.
    const last = { offset: 688, viewport: 520, removed: 432 };
    const grown = closedOffset({ ...last, content: 1360 + 264 });
    expect(grown).toBe(672);
    // Con la misura di prima delle righe finirebbero sotto lo schermo.
    expect(closedOffset({ ...last, content: 1360 })).toBe(408);
  });

  it('una lista che ora sta tutta nello schermo torna all’inizio', () => {
    expect(closedOffset({ offset: 80, viewport: 500, content: 600, removed: 400 })).toBe(0);
  });
});
