/**
 * Un'impostazione dell'utente mostrata da un provider (colori dei macro RF-59, aspetto RF-162),
 * senza React: di chi è il valore, quando una lettura vale ancora, l'ordine delle scritture e il
 * ripristino dopo un errore.
 *
 * - Ogni `setUser` apre una generazione nuova, anche con lo stesso account (si esce e si
 *   rientra): la lettura riparte, e una lettura di una generazione vecchia non vale.
 * - Una scelta fatta mentre si legge vince sulla lettura; chi rilegge ricomincia dopo averla
 *   salvata, o il resto del valore resterebbe quello di prima.
 * - Le scritture vanno in coda, nell'ordine dei tocchi. Se una fallisce, dopo l'ultima si
 *   rilegge ciò che è salvato davvero, a meno che nel frattempo l'utente non scelga ancora.
 * - Un testo che si sta scrivendo (`saveLater`) si vede subito e si salva quando ci si ferma, o
 *   prima con `flush`. Rileggere, uscire o cambiare account lo salva prima, per chi l'ha scritto:
 *   chi scrive decide se a quel punto si può ancora (dopo una pulizia no, `appearanceStore`).
 */

/** Quanto si aspetta dopo l'ultimo tasto prima di salvare un testo. */
export const SAVE_DELAY_MS = 600;

export interface SettingDeps<T> {
  /** Senza utente, o prima di aver letto. */
  empty: T;
  /** Se risponde subito, senza promessa, il valore è già giusto alla prima schermata. */
  read: (userId: string) => T | Promise<T>;
  /**
   * Come si rilegge dopo, se `read` è sincrona. Una lettura sincrona ferma l'app finché il
   * database non è libero, e mentre un'altra scrittura aspetta il suo turno sono secondi.
   */
  reread?: (userId: string) => Promise<T>;
  /** Il valore da mostrare è cambiato. */
  onChange: (value: T) => void;
  onError: (kind: 'read' | 'write', error: unknown) => void;
}

export interface SettingController<T> {
  /** L'account corrente (undefined: nessuno, quindi i predefiniti). */
  setUser: (userId: string | undefined) => Promise<void>;
  /** Rilegge: la sincronizzazione può aver portato una scelta fatta su un altro telefono. */
  refresh: () => Promise<void>;
  /** Mostra subito il valore cambiato e mette in coda la sua scrittura. */
  save: (
    change: (current: T) => T,
    write: (userId: string, next: T) => Promise<void>,
  ) => Promise<void>;
  /**
   * Come `save`, per un testo che cambia a ogni tasto: la scrittura aspetta che ci si fermi, e
   * una nuova chiamata sostituisce quella in attesa. Si usa per un campo solo.
   */
  saveLater: (change: (current: T) => T, write: (userId: string, next: T) => Promise<void>) => void;
  /** Salva adesso il testo in attesa: si lascia il campo, la schermata o l'app. */
  flush: () => Promise<void>;
  value: () => T;
}

export function createSettingController<T>(deps: SettingDeps<T>): SettingController<T> {
  let userId: string | undefined;
  let value = deps.empty;
  let generation = 0;
  // Quante scelte ha fatto l'utente: una lettura partita prima dell'ultima non la copre.
  let touches = 0;
  let lastWrite = 0;
  let failed = false;
  let queue: Promise<void> = Promise.resolve();
  let waiting: { write: () => void; timer: ReturnType<typeof setTimeout> } | null = null;

  function show(next: T) {
    value = next;
    deps.onChange(next);
  }

  /**
   * Legge il valore salvato e lo mostra, se nel frattempo niente l'ha reso vecchio. false se
   * l'ha superato una scelta fatta intanto: dopo averla salvata si rilegge.
   */
  async function load(user: string, read = deps.reread ?? deps.read): Promise<boolean> {
    const gen = generation;
    const touch = touches;
    try {
      const reading = read(user);
      const saved = reading instanceof Promise ? await reading : reading;
      const current = gen === generation && touch === touches;
      // Dopo ogni giro di sync si rilegge: lo stesso valore non deve ridisegnare l'app.
      if (current && JSON.stringify(saved) !== JSON.stringify(value)) show(saved);
    } catch (error: unknown) {
      if (gen === generation) deps.onError('read', error);
    }
    return gen !== generation || touch === touches;
  }

  /** Mette in coda una scrittura per l'utente di adesso. */
  function enqueue(user: string, write: () => Promise<void>) {
    lastWrite += 1;
    const seq = lastWrite;
    const gen = generation;
    queue = queue.then(async () => {
      try {
        await write();
      } catch (error: unknown) {
        failed = true;
        deps.onError('write', error);
      }
      // Con un testo ancora in attesa si rilegge dopo di lui, o lo si cancellerebbe.
      if (!failed || seq !== lastWrite || waiting !== null) return;
      // Superata da una scelta: rilegge la scrittura di quella, che viene dopo.
      failed = gen === generation && !(await load(user));
    });
  }

  /** Mostra subito il valore cambiato; dà l'utente a cui salvarlo, se c'è. */
  function choose(change: (current: T) => T): string | undefined {
    if (userId === undefined) return undefined;
    touches += 1;
    show(change(value));
    return userId;
  }

  function flush(): Promise<void> {
    if (waiting !== null) {
      const { write, timer } = waiting;
      clearTimeout(timer);
      waiting = null;
      write();
    }
    return queue;
  }

  return {
    async setUser(next) {
      void flush();
      generation += 1;
      if (next !== userId) show(deps.empty);
      userId = next;
      if (next !== undefined) await load(next, deps.read);
    },
    async refresh() {
      const gen = generation;
      let touch: number;
      // Chi sceglie ancora mentre si aspetta o si legge va salvato prima, o la rilettura
      // mostrerebbe il valore di prima.
      do {
        touch = touches;
        await flush();
        if (userId !== undefined && gen === generation && touch === touches) await load(userId);
      } while (gen === generation && touch !== touches);
    },
    save(change, write) {
      const user = choose(change);
      if (user === undefined) return Promise.resolve();
      const next = value;
      enqueue(user, () => write(user, next));
      return queue;
    },
    saveLater(change, write) {
      const user = choose(change);
      if (user === undefined) return;
      if (waiting !== null) clearTimeout(waiting.timer);
      const next = value;
      waiting = {
        write: () => enqueue(user, () => write(user, next)),
        timer: setTimeout(() => void flush(), SAVE_DELAY_MS),
      };
    },
    flush,
    value: () => value,
  };
}
