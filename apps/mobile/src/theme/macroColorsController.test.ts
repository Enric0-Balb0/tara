import { describe, expect, it } from 'vitest';

import { createMacroColorsController } from './macroColorsController';
import type { MacroColorChoice } from './macroColors';

const A = 'utente-a';
const B = 'utente-b';

interface Deferred<T> {
  promise: Promise<T>;
  resolve: (value: T) => void;
  reject: (error: unknown) => void;
}

function deferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((ok, ko) => {
    resolve = ok;
    reject = ko;
  });
  return { promise, resolve, reject };
}

/** Un archivio finto: ogni lettura e scrittura aspetta che il test la chiuda. */
function setup() {
  const reads: { userId: string; done: Deferred<MacroColorChoice> }[] = [];
  const writes: { userId: string; choice: MacroColorChoice; done: Deferred<void> }[] = [];
  const shown: MacroColorChoice[] = [];
  const errors: string[] = [];
  const controller = createMacroColorsController({
    read: (userId) => {
      const done = deferred<MacroColorChoice>();
      reads.push({ userId, done });
      return done.promise;
    },
    write: (userId, choice) => {
      const done = deferred<void>();
      writes.push({ userId, choice, done });
      return done.promise;
    },
    onChange: (choice) => shown.push(choice),
    onError: (kind) => errors.push(kind),
  });
  return { controller, reads, writes, shown, errors };
}

/** Lascia girare le promesse in coda. */
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

describe('controller dei colori dei macro', () => {
  it('all’accesso legge la scelta salvata e la mostra', async () => {
    const { controller, reads, shown } = setup();
    void controller.setUser(A);
    expect(reads.map((r) => r.userId)).toEqual([A]);
    reads[0]?.done.resolve({ protein: 'fucsia' });
    await settle();
    expect(controller.choice()).toEqual({ protein: 'fucsia' });
    expect(shown.at(-1)).toEqual({ protein: 'fucsia' });
  });

  it('una scelta si vede subito e si salva', async () => {
    const { controller, reads, writes, shown } = setup();
    void controller.setUser(A);
    reads[0]?.done.resolve({});
    await settle();
    void controller.choose('protein', 'fucsia');
    expect(shown.at(-1)).toEqual({ protein: 'fucsia' });
    await settle();
    expect(writes.map((w) => [w.userId, w.choice])).toEqual([[A, { protein: 'fucsia' }]]);
  });

  it('due tocchi rapidi si sommano e si scrivono nell’ordine', async () => {
    const { controller, reads, writes } = setup();
    void controller.setUser(A);
    reads[0]?.done.resolve({});
    await settle();
    void controller.choose('protein', 'fucsia');
    void controller.choose('fat', 'ambra');
    await settle();
    // La seconda scrittura parte solo quando la prima ha finito.
    expect(writes).toHaveLength(1);
    writes[0]?.done.resolve();
    await settle();
    expect(writes.map((w) => w.choice)).toEqual([
      { protein: 'fucsia' },
      { protein: 'fucsia', fat: 'ambra' },
    ]);
    expect(controller.choice()).toEqual({ protein: 'fucsia', fat: 'ambra' });
  });

  it('il predefinito toglie il macro dalla scelta; il ripristino li toglie tutti', async () => {
    const { controller, reads, writes } = setup();
    void controller.setUser(A);
    reads[0]?.done.resolve({ protein: 'fucsia', fat: 'ambra' });
    await settle();
    void controller.choose('protein', null);
    expect(controller.choice()).toEqual({ fat: 'ambra' });
    void controller.reset();
    expect(controller.choice()).toEqual({});
    await settle();
    writes[0]?.done.resolve();
    await settle();
    expect(writes.map((w) => w.choice)).toEqual([{ fat: 'ambra' }, {}]);
  });

  it('una scelta fatta durante la lettura vince su quella letta', async () => {
    const { controller, reads } = setup();
    void controller.setUser(A);
    void controller.choose('protein', 'rosa');
    reads[0]?.done.resolve({ protein: 'fucsia' });
    await settle();
    expect(controller.choice()).toEqual({ protein: 'rosa' });
  });

  it('senza utente non salva e mostra i predefiniti', async () => {
    const { controller, writes } = setup();
    await controller.choose('protein', 'fucsia');
    expect(writes).toHaveLength(0);
    expect(controller.choice()).toEqual({});
  });

  it('cambiando account mostra i predefiniti finché non legge quelli del nuovo utente', async () => {
    const { controller, reads } = setup();
    void controller.setUser(A);
    reads[0]?.done.resolve({ protein: 'fucsia' });
    await settle();
    void controller.setUser(B);
    expect(controller.choice()).toEqual({});
    // Poi arriva la scelta di B.
    reads[1]?.done.resolve({ carbs: 'viola' });
    await settle();
    expect(controller.choice()).toEqual({ carbs: 'viola' });
  });

  it('una lettura vecchia, arrivata dopo un cambio di account, non vale', async () => {
    const { controller, reads } = setup();
    void controller.setUser(A);
    void controller.setUser(B);
    reads[1]?.done.resolve({ carbs: 'viola' });
    await settle();
    reads[0]?.done.resolve({ protein: 'fucsia' });
    await settle();
    expect(controller.choice()).toEqual({ carbs: 'viola' });
  });

  // M1: con la sincronizzazione la scelta può cambiare da un altro telefono.
  it('rientrando con lo stesso account rilegge la scelta', async () => {
    const { controller, reads } = setup();
    void controller.setUser(A);
    void controller.choose('protein', 'fucsia');
    reads[0]?.done.resolve({});
    await settle();
    void controller.setUser(undefined);
    expect(controller.choice()).toEqual({});
    void controller.setUser(A);
    expect(reads.map((r) => r.userId)).toEqual([A, A]);
    reads[1]?.done.resolve({ protein: 'lampone' });
    await settle();
    expect(controller.choice()).toEqual({ protein: 'lampone' });
  });

  it('lo stesso account di nuovo, senza uscire, tiene la scelta mentre rilegge', async () => {
    const { controller, reads } = setup();
    void controller.setUser(A);
    reads[0]?.done.resolve({ protein: 'fucsia' });
    await settle();
    void controller.setUser(A);
    expect(controller.choice()).toEqual({ protein: 'fucsia' });
    reads[1]?.done.resolve({ protein: 'rosa' });
    await settle();
    expect(controller.choice()).toEqual({ protein: 'rosa' });
  });

  it('dopo un giro di sync mostra i colori scelti su un altro telefono', async () => {
    const { controller, reads } = setup();
    void controller.setUser(A);
    reads[0]?.done.resolve({ protein: 'fucsia' });
    await settle();
    void controller.refresh();
    await settle();
    reads[1]?.done.resolve({ protein: 'rosa' });
    await settle();
    expect(controller.choice()).toEqual({ protein: 'rosa' });
  });

  it('una lettura fallita di un account che non c’è più non si segnala', async () => {
    const { controller, reads, errors } = setup();
    void controller.setUser(A);
    void controller.setUser(undefined);
    reads[0]?.done.reject(new Error('disco'));
    await settle();
    expect(errors).toEqual([]);
  });

  it('una scrittura fallita dopo un cambio di account non rilegge', async () => {
    const { controller, reads, writes, errors } = setup();
    void controller.setUser(A);
    reads[0]?.done.resolve({});
    await settle();
    void controller.choose('protein', 'rosa');
    await settle();
    void controller.setUser(B);
    writes[0]?.done.reject(new Error('disco pieno'));
    await settle();
    expect(errors).toEqual(['write']);
    expect(reads.map((r) => r.userId)).toEqual([A, B]);
  });

  it('se la lettura fallisce lo dice e resta sui predefiniti', async () => {
    const { controller, reads, errors } = setup();
    void controller.setUser(A);
    reads[0]?.done.reject(new Error('disco'));
    await settle();
    expect(errors).toEqual(['read']);
    expect(controller.choice()).toEqual({});
  });

  it('se l’ultima scrittura fallisce lo dice e torna a mostrare la scelta salvata', async () => {
    const { controller, reads, writes, errors } = setup();
    void controller.setUser(A);
    reads[0]?.done.resolve({ protein: 'fucsia' });
    await settle();
    void controller.choose('protein', 'rosa');
    await settle();
    writes[0]?.done.reject(new Error('disco pieno'));
    await settle();
    expect(errors).toEqual(['write']);
    expect(reads).toHaveLength(2);
    reads[1]?.done.resolve({ protein: 'fucsia' });
    await settle();
    expect(controller.choice()).toEqual({ protein: 'fucsia' });
  });

  // M2: la scrittura dopo quella fallita salva ciò che si vede; rileggere lo coprirebbe.
  it('se fallisce una scrittura seguita da un’altra, vince la successiva', async () => {
    const { controller, reads, writes, errors } = setup();
    void controller.setUser(A);
    reads[0]?.done.resolve({});
    await settle();
    void controller.choose('protein', 'rosa');
    void controller.choose('fat', 'ambra');
    await settle();
    writes[0]?.done.reject(new Error('disco pieno'));
    await settle();
    expect(errors).toEqual(['write']);
    expect(reads).toHaveLength(1);
    writes[1]?.done.resolve();
    await settle();
    expect(controller.choice()).toEqual({ protein: 'rosa', fat: 'ambra' });
  });

  it('una scelta fatta mentre rilegge dopo un errore vince sulla rilettura', async () => {
    const { controller, reads, writes } = setup();
    void controller.setUser(A);
    reads[0]?.done.resolve({});
    await settle();
    void controller.choose('protein', 'rosa');
    await settle();
    writes[0]?.done.reject(new Error('disco pieno'));
    await settle();
    void controller.choose('protein', 'lampone');
    reads[1]?.done.resolve({});
    await settle();
    expect(controller.choice()).toEqual({ protein: 'lampone' });
  });
});
