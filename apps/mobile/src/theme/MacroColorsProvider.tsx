import { createContext, type ReactNode, useContext, useEffect, useMemo, useState } from 'react';
import { Alert } from 'react-native';

import { useDatabase } from '@/data/DatabaseProvider';
import { macroColorChoice, setMacroColorChoice } from '@/data/macroColorsStore';
import { useSession } from '@/data/SessionProvider';
import { useSync } from '@/data/SyncProvider';
import { WritesClosedError } from '@/data/writeGate';

import type { MacroToken } from './colors';
import type { MacroColorChoice } from './macroColors';
import { createMacroColorsController } from './macroColorsController';

interface MacroColorsState {
  choice: MacroColorChoice;
  /** Sceglie la tinta di un macro (null: il predefinito) e la salva subito. */
  choose: (macro: MacroToken, tintId: string | null) => void;
  /** Tutti i macro tornano al predefinito. */
  reset: () => void;
}

/** Letto da `useTheme`: fuori dal provider (o prima dell'accesso) i colori sono i predefiniti. */
export const MacroColorsContext = createContext<MacroColorsState | null>(null);

/**
 * Colori dei macro scelti dall'utente (RF-59), per tutta l'app: un solo punto di
 * applicazione, `useTheme`, che sostituisce `protein`, `carbs`, `fat` e `fiber` del tema.
 * La logica (account, letture, coda delle scritture, errori) sta in `macroColorsController`;
 * qui solo il collegamento con il database, la sessione e React.
 */
export function MacroColorsProvider({ children }: { children: ReactNode }) {
  const db = useDatabase();
  const { session } = useSession();
  const userId = session?.user.id;
  const [choice, setChoice] = useState<MacroColorChoice>({});
  const [controller] = useState(() =>
    createMacroColorsController({
      read: (user) => macroColorChoice(db, user),
      write: (user, next) => setMacroColorChoice(db, user, next, new Date()),
      onChange: setChoice,
      onError: (kind, error) => {
        if (kind === 'read') {
          console.error('Colori dei macro non letti', error);
          return;
        }
        // Un colore ancora in coda mentre si cancella tutto: non c'è niente da riprovare.
        if (error instanceof WritesClosedError) return;
        console.error('Colori dei macro non salvati', error);
        Alert.alert('Colore non salvato', 'Il telefono non è riuscito a salvarlo. Riprova.');
      },
    }),
  );

  useEffect(() => {
    void controller.setUser(userId);
  }, [controller, userId]);

  // Un giro di sync può aver portato i colori scelti su un altro telefono.
  const { lastSuccessAt } = useSync().state;
  useEffect(() => {
    if (lastSuccessAt !== null) void controller.refresh();
  }, [controller, lastSuccessAt]);

  const value = useMemo(
    () => ({
      choice,
      choose: (macro: MacroToken, tintId: string | null) => void controller.choose(macro, tintId),
      reset: () => void controller.reset(),
    }),
    [choice, controller],
  );
  return <MacroColorsContext.Provider value={value}>{children}</MacroColorsContext.Provider>;
}

export function useMacroColors(): MacroColorsState {
  const state = useContext(MacroColorsContext);
  if (!state) throw new Error('useMacroColors fuori da MacroColorsProvider');
  return state;
}
