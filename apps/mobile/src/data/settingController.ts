/**
 * Un'impostazione dell'utente mostrata da un provider (colori dei macro RF-59, aspetto RF-162),
 * senza React: di chi è il valore, quando una lettura vale ancora, l'ordine delle scritture e il
 * ripristino dopo un errore.
 *
 * - Ogni `setUser` apre una generazione nuova, anche con lo stesso account (si esce e si
 *   rientra): la lettura riparte, e una lettura di una generazione vecchia non vale.
 * - Una scelta fatta mentre si legge vince sulla lettura.
 * - Le scritture vanno in coda, nell'ordine dei tocchi. Se una fallisce, dopo l'ultima si
 *   rilegge ciò che è salvato davvero, a meno che nel frattempo l'utente non scelga ancora.
 */

export interface SettingDeps<T> {
  /** Senza utente, o prima di aver letto. */
  empty: T;
  /** Se risponde subito, senza promessa, il valore è già giusto alla prima schermata. */
  read: (userId: string) => T | Promise<T>;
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

  function show(next: T) {
    value = next;
    deps.onChange(next);
  }

  /** Legge il valore salvato e lo mostra, se nel frattempo niente l'ha reso vecchio. */
  async function load(user: string): Promise<void> {
    const gen = generation;
    const touch = touches;
    try {
      const reading = deps.read(user);
      const saved = reading instanceof Promise ? await reading : reading;
      const current = gen === generation && touch === touches;
      // Dopo ogni giro di sync si rilegge: lo stesso valore non deve ridisegnare l'app.
      if (current && JSON.stringify(saved) !== JSON.stringify(value)) show(saved);
    } catch (error: unknown) {
      if (gen === generation) deps.onError('read', error);
    }
  }

  return {
    setUser(next) {
      generation += 1;
      if (next !== userId) show(deps.empty);
      userId = next;
      return next === undefined ? Promise.resolve() : load(next);
    },
    async refresh() {
      const gen = generation;
      await queue;
      if (userId !== undefined && gen === generation) await load(userId);
    },
    save(change, write) {
      const user = userId;
      if (user === undefined) return Promise.resolve();
      const next = change(value);
      touches += 1;
      show(next);
      lastWrite += 1;
      const seq = lastWrite;
      const gen = generation;
      queue = queue.then(async () => {
        try {
          await write(user, next);
        } catch (error: unknown) {
          failed = true;
          deps.onError('write', error);
        }
        if (!failed || seq !== lastWrite) return;
        failed = false;
        if (gen === generation) await load(user);
      });
      return queue;
    },
    value: () => value,
  };
}
