import { describe, expect, it } from 'vitest';

import {
  DROP_REACH,
  dropMeal,
  EDGE_SPEED,
  EDGE_ZONE,
  edgeSpeed,
  restingPlace,
  samePlaces,
  scrolledTo,
} from './entryDrag';

/** Tre pasti alti 100, distanti 4, in una lista che si vede da 200 a 800. */
const BANDS = [
  { id: 'colazione', top: 300, bottom: 400 },
  { id: 'pranzo', top: 404, bottom: 504 },
  { id: 'cena', top: 508, bottom: 608 },
];
const VIEW = { top: 200, height: 600 };

describe('dropMeal', () => {
  const at = (finger: number, offset = 0, own = 'spuntino') =>
    dropMeal({ finger, offset, view: VIEW, bands: BANDS, own });

  it('il pasto sotto il dito, contando quanto è scorsa la lista', () => {
    expect(at(550)).toBe('colazione');
    expect(at(650)).toBe('pranzo');
    expect(at(550, 200)).toBe('cena');
  });

  it('nello spazio tra due pasti vale il più vicino', () => {
    expect(at(601)).toBe('colazione');
    expect(at(603)).toBe('pranzo');
  });

  it('sopra il primo e sotto l’ultimo c’è poco margine, poi si è fuori', () => {
    expect(at(500 - DROP_REACH)).toBe('colazione');
    expect(at(500 - DROP_REACH - 1)).toBeNull();
    expect(at(608 - 100 + 200 + DROP_REACH, 100)).toBe('cena');
    expect(at(608 - 100 + 200 + DROP_REACH + 1, 100)).toBeNull();
  });

  it('nel suo stesso pasto non c’è niente da spostare', () => {
    expect(at(550, 0, 'colazione')).toBeNull();
    // Nemmeno sul bordo: non diventa il pasto vicino.
    expect(at(601, 0, 'colazione')).toBeNull();
  });

  it('fuori dalla lista, sull’intestazione o sulla ricerca, si è fuori', () => {
    expect(at(199, 300)).toBeNull();
    expect(at(801, 0)).toBeNull();
  });

  it('senza pasti misurati non c’è un pasto', () => {
    expect(dropMeal({ finger: 500, offset: 0, view: VIEW, bands: [], own: null })).toBeNull();
  });
});

describe('edgeSpeed', () => {
  const at = (finger: number) => edgeSpeed(finger, VIEW);

  it('lontano dai bordi la lista sta ferma', () => {
    expect(at(500)).toBe(0);
    expect(at(200 + EDGE_ZONE)).toBe(0);
    expect(at(800 - EDGE_ZONE)).toBe(0);
  });

  it('cresce avvicinandosi al bordo: in su con il segno meno, in giù con il più', () => {
    expect(at(200 + EDGE_ZONE / 2)).toBeCloseTo(-EDGE_SPEED / 4);
    expect(at(800 - EDGE_ZONE / 2)).toBeCloseTo(EDGE_SPEED / 4);
    expect(Math.abs(at(200 + EDGE_ZONE * 0.9))).toBeLessThan(EDGE_SPEED / 50);
  });

  it('oltre il bordo resta la velocità massima', () => {
    expect(at(200)).toBe(-EDGE_SPEED);
    expect(at(120)).toBe(-EDGE_SPEED);
    expect(at(900)).toBe(EDGE_SPEED);
  });

  it('in una lista bassa le due zone non si toccano', () => {
    const low = { top: 0, height: 160 };
    expect(edgeSpeed(80, low)).toBe(0);
    expect(edgeSpeed(20, low)).toBeLessThan(0);
    expect(edgeSpeed(140, low)).toBeGreaterThan(0);
  });

  it('una lista non ancora misurata non scorre', () => {
    expect(edgeSpeed(100, { top: 0, height: 0 })).toBe(0);
  });
});

describe('scrolledTo', () => {
  const next = (offset: number, speed: number, elapsed = 16) =>
    scrolledTo({ offset, speed, elapsed, max: 1000 });

  it('avanza in proporzione al tempo passato', () => {
    expect(next(100, 500, 20)).toBe(110);
    expect(next(100, -500, 20)).toBe(90);
  });

  it('si ferma all’inizio e alla fine della lista', () => {
    expect(next(2, -700)).toBe(0);
    expect(next(999, 700)).toBe(1000);
    expect(scrolledTo({ offset: 0, speed: 700, elapsed: 16, max: -50 })).toBe(0);
  });

  it('dopo un fotogramma perso non salta', () => {
    expect(next(100, 500, 400)).toBe(next(100, 500, 32));
  });
});

describe('restingPlace', () => {
  const rest = (at: number, offset = 0) => restingPlace({ at, offset, view: VIEW, row: 44 });

  it('sopra la riga, contando quanto è scorsa la lista', () => {
    expect(rest(300)).toEqual({ to: 500, seen: true });
    expect(rest(300, 120)).toEqual({ to: 380, seen: true });
  });

  it('una riga che spunta appena si vede ancora', () => {
    expect(rest(0, 44)).toEqual({ to: 156, seen: true });
    expect(rest(600)).toEqual({ to: 800, seen: true });
  });

  it('fuori dalla vista si ferma oltre il bordo da quella parte', () => {
    expect(rest(0, 400)).toEqual({ to: 156, seen: false });
    expect(rest(1500)).toEqual({ to: 800, seen: false });
  });
});

describe('samePlaces', () => {
  const entry = (id: string, mealSlotId: string, quantity = 100) => ({ id, mealSlotId, quantity });
  const DAY = [entry('a', 'pranzo'), entry('b', 'cena')];

  it('una quantità cambiata non sposta le voci', () => {
    expect(samePlaces(DAY, [entry('a', 'pranzo', 110), entry('b', 'cena')])).toBe(true);
  });

  it('una voce in più, in meno o in un altro pasto sì', () => {
    expect(samePlaces(DAY, [...DAY, entry('c', 'cena')])).toBe(false);
    expect(samePlaces(DAY, DAY.slice(1))).toBe(false);
    expect(samePlaces(DAY, [entry('a', 'cena'), entry('b', 'cena')])).toBe(false);
  });
});
