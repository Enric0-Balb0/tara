import { useSQLiteContext } from 'expo-sqlite';
import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { Alert } from 'react-native';

import { macroColorChoice, setMacroColorChoice } from '@/data/macroColorsStore';
import { useSession } from '@/data/SessionProvider';
import type { SqlDatabase } from '@/data/sql';

import type { MacroToken } from './colors';
import type { MacroColorChoice } from './macroColors';

interface MacroColorsState {
  choice: MacroColorChoice;
  /** Sceglie la tinta di un macro (null: il predefinito) e la salva subito. */
  choose: (macro: MacroToken, tintId: string | null) => void;
  /** Tutti i macro tornano al predefinito. */
  reset: () => void;
}

const EMPTY: MacroColorChoice = {};

interface Owned {
  userId: string | undefined;
  choice: MacroColorChoice;
}

/** Letto da `useTheme`: fuori dal provider (o prima dell'accesso) i colori sono i predefiniti. */
export const MacroColorsContext = createContext<MacroColorsState | null>(null);

/**
 * Colori dei macro scelti dall'utente (RF-59), per tutta l'app: un solo punto di
 * applicazione, `useTheme`, che sostituisce `protein`, `carbs`, `fat` e `fiber` del tema.
 * La scelta si vede subito e si salva in coda; se il salvataggio fallisce si rilegge
 * quella salvata e lo si dice.
 */
export function MacroColorsProvider({ children }: { children: ReactNode }) {
  const db: SqlDatabase = useSQLiteContext();
  const { session } = useSession();
  const userId = session?.user.id;
  // La scelta è di un utente: dopo un cambio di account, finché non si legge, i predefiniti.
  const [state, setState] = useState<Owned>({ userId: undefined, choice: EMPTY });
  const choice = state.userId === userId ? state.choice : EMPTY;
  // L'ultima scelta, anche prima che React la renda: due tocchi rapidi non si perdono.
  const latest = useRef<Owned>(state);
  // Le scritture vanno una dopo l'altra, nell'ordine dei tocchi.
  const queue = useRef<Promise<void>>(Promise.resolve());

  const apply = useCallback((owned: Owned) => {
    latest.current = owned;
    setState(owned);
  }, []);

  const load = useCallback(
    async (user: string) => apply({ userId: user, choice: await macroColorChoice(db, user) }),
    [apply, db],
  );

  useEffect(() => {
    if (userId === undefined) return;
    let live = true;
    macroColorChoice(db, userId)
      .then((saved) => {
        // Una scelta fatta nel frattempo vince su quella letta.
        if (live && latest.current.userId !== userId) apply({ userId, choice: saved });
      })
      .catch((error: unknown) => console.error('Colori dei macro non letti', error));
    return () => {
      live = false;
    };
  }, [apply, db, userId]);

  const save = useCallback(
    (change: (current: MacroColorChoice) => MacroColorChoice) => {
      if (userId === undefined) return;
      const current = latest.current.userId === userId ? latest.current.choice : EMPTY;
      const next = change(current);
      apply({ userId, choice: next });
      queue.current = queue.current
        .then(() => setMacroColorChoice(db, userId, next, new Date()))
        .catch(async (error: unknown) => {
          console.error('Colori dei macro non salvati', error);
          Alert.alert('Colore non salvato', 'Il telefono non è riuscito a salvarlo. Riprova.');
          // Torna a mostrare la scelta salvata.
          await load(userId).catch(() => undefined);
        });
    },
    [apply, db, load, userId],
  );

  const choose = useCallback(
    (macro: MacroToken, tintId: string | null) =>
      save(({ [macro]: _previous, ...rest }) =>
        tintId === null ? rest : { ...rest, [macro]: tintId },
      ),
    [save],
  );

  const reset = useCallback(() => save(() => EMPTY), [save]);

  const value = useMemo(() => ({ choice, choose, reset }), [choice, choose, reset]);
  return <MacroColorsContext.Provider value={value}>{children}</MacroColorsContext.Provider>;
}

export function useMacroColors(): MacroColorsState {
  const state = useContext(MacroColorsContext);
  if (!state) throw new Error('useMacroColors fuori da MacroColorsProvider');
  return state;
}
