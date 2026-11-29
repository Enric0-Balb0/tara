/**
 * La logica di `MacroColorsProvider` (RF-59), senza React: di chi è la scelta, quando una
 * lettura vale ancora, l'ordine delle scritture e il ripristino dopo un errore.
 *
 * - Ogni `setUser` apre una generazione nuova, anche con lo stesso account (si esce e si
 *   rientra): la lettura riparte, e una lettura di una generazione vecchia non vale.
 * - Una scelta fatta mentre si legge vince sulla lettura.
 * - Le scritture vanno in coda, nell'ordine dei tocchi, ognuna con il suo numero. Se ne
 *   fallisce una e dopo ce n'è un'altra, vince la successiva (salva ciò che si vede); se è
 *   l'ultima si rilegge la scelta salvata, a meno che nel frattempo l'utente non scelga ancora.
 */

import type { MacroToken } from './colors';
import type { MacroColorChoice } from './macroColors';

export interface MacroColorsDeps {
  read: (userId: string) => Promise<MacroColorChoice>;
  write: (userId: string, choice: MacroColorChoice) => Promise<void>;
  /** La scelta da mostrare è cambiata. */
  onChange: (choice: MacroColorChoice) => void;
  onError: (kind: 'read' | 'write', error: unknown) => void;
}

export interface MacroColorsController {
  /** L'account corrente (undefined: nessuno, quindi i predefiniti). */
  setUser: (userId: string | undefined) => Promise<void>;
  /** La tinta di un macro (null: il predefinito), mostrata subito e salvata in coda. */
  choose: (macro: MacroToken, tintId: string | null) => Promise<void>;
  /** Tutti i macro al predefinito. */
  reset: () => Promise<void>;
  choice: () => MacroColorChoice;
}

const EMPTY: MacroColorChoice = {};

export function createMacroColorsController(deps: MacroColorsDeps): MacroColorsController {
  let userId: string | undefined;
  let choice = EMPTY;
  let generation = 0;
  // Quante scelte ha fatto l'utente: una lettura partita prima dell'ultima non la copre.
  let touches = 0;
  let lastWrite = 0;
  let queue: Promise<void> = Promise.resolve();

  function show(next: MacroColorChoice) {
    choice = next;
    deps.onChange(next);
  }

  /** Legge la scelta salvata e la mostra, se nel frattempo niente l'ha resa vecchia. */
  async function load(user: string): Promise<void> {
    const gen = generation;
    const touch = touches;
    try {
      const saved = await deps.read(user);
      if (gen === generation && touch === touches) show(saved);
    } catch (error: unknown) {
      if (gen === generation) deps.onError('read', error);
    }
  }

  function save(change: (current: MacroColorChoice) => MacroColorChoice): Promise<void> {
    const user = userId;
    if (user === undefined) return Promise.resolve();
    const next = change(choice);
    touches += 1;
    show(next);
    lastWrite += 1;
    const seq = lastWrite;
    const gen = generation;
    queue = queue.then(async () => {
      try {
        await deps.write(user, next);
      } catch (error: unknown) {
        deps.onError('write', error);
        // Solo l'ultima scrittura rilegge: una successiva salverà ciò che si vede.
        if (seq === lastWrite && gen === generation) await load(user);
      }
    });
    return queue;
  }

  return {
    setUser(next) {
      generation += 1;
      if (next !== userId) show(EMPTY);
      userId = next;
      return next === undefined ? Promise.resolve() : load(next);
    },
    choose: (macro, tintId) =>
      save(({ [macro]: _previous, ...rest }) =>
        tintId === null ? rest : { ...rest, [macro]: tintId },
      ),
    reset: () => save(() => EMPTY),
    choice: () => choice,
  };
}
