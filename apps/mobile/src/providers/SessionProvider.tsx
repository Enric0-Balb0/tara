import type { Session } from '@supabase/supabase-js';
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

import { API_URL } from '@/config';

import { useWriteGate } from './DatabaseProvider';
import { clearAsideDatabases } from '@/data/database/dbEncryption';
import { asideDatabasesPorts } from '@/data/database/dbEncryptionPorts';
import { registerMe } from '@/data/account/me';
import { wipePersonalData } from '@/data/account/privacyStore';
import { type Exclusive, nextSession, readStoredSession, runSignOut } from '@/data/account/session';
import { clearSharedFiles } from '@/data/sharedFiles';
import { sharedFilesPorts } from '@/data/sharedFilesPorts';
import { AUTH_STORAGE_KEY, authStorage, supabase } from '@/data/account/supabase';

interface SessionState {
  /** Sessione salvata sul telefono: c'è finché non si esce (vedi `session.ts`). */
  session: Session | null;
  /**
   * Esce da questo telefono; il catalogo resta. Con `wipe` toglie prima i dati dell'utente
   * dal telefono (RNF-09b): se la pulizia fallisce non esce. Gli errori sono `SignOutError`,
   * da mostrare con `signOutFailure`.
   */
  signOut: (options: { wipe: boolean }) => Promise<void>;
  /**
   * La sincronizzazione (`SyncProvider`) si registra qui: una pulizia aspetta il giro in corso
   * e non ne lascia partire altri finché non è uscita. null toglie la guardia.
   */
  setWipeGuard: (guard: Exclusive | null) => void;
  /**
   * I promemoria (`RemindersProvider`) si registrano qui: a ogni uscita le notifiche programmate e
   * quelle sullo schermo si tolgono. null toglie la registrazione.
   */
  setClearReminders: (clear: (() => Promise<void>) | null) => void;
}

/**
 * Dopo un accesso riuscito: chiede `GET /v1/me` perché il backend crei l'utente. Senza
 * attendere; un fallimento finisce nel log e basta.
 */
export function announceSignIn(accessToken: string): void {
  void registerMe(accessToken, { apiUrl: API_URL }).then((result) => {
    if (result.kind === 'failed') console.warn(`GET /v1/me non riuscita: ${result.reason}`);
  });
}

const SessionContext = createContext<SessionState | null>(null);

/**
 * Sessione di Supabase Auth per tutta l'app. La sessione salvata (cifrata, vedi
 * `secureSessionStorage.ts`) si legge al primo render con `peek`, sincrono: il gate d'avvio
 * (`DatabaseProvider`) ha già atteso `authStorage.load([AUTH_STORAGE_KEY])` prima di montare
 * questo provider, quindi l'app non mostra mai la schermata di accesso a chi è già dentro,
 * nemmeno per un istante.
 */
export function SessionProvider({ children }: { children: ReactNode }) {
  const gate = useWriteGate();
  const [session, setSession] = useState<Session | null>(() =>
    readStoredSession(authStorage.peek(AUTH_STORAGE_KEY)),
  );

  useEffect(() => {
    // Niente chiamate a supabase.auth dentro il listener: supabase-js le blocca finché
    // il listener non ha finito.
    const { data } = supabase.auth.onAuthStateChange((event, changed) => {
      // Prima delle schermate: dopo un accesso le loro prime scritture devono passare.
      gate.authChanged(event, changed !== null);
      setSession((current) => nextSession(current, event, changed));
    });
    return () => data.subscription.unsubscribe();
  }, [gate]);

  const userId = session?.user.id ?? null;
  const wipeGuard = useRef<Exclusive | null>(null);
  const setWipeGuard = useCallback((guard: Exclusive | null) => {
    wipeGuard.current = guard;
  }, []);
  const clearReminders = useRef<(() => Promise<void>) | null>(null);
  const setClearReminders = useCallback((clear: (() => Promise<void>) | null) => {
    clearReminders.current = clear;
  }, []);
  const signOut = useCallback(
    ({ wipe }: { wipe: boolean }) =>
      runSignOut({
        wipe,
        userId,
        exclusive: wipeGuard.current ?? undefined,
        refuseWrites: gate.closeWhile,
        wipeData: async (id) => {
          await wipePersonalData(gate.direct, id);
          // Anche i database messi da parte dalla cifratura (RNF-15): possono avere dati.
          await clearAsideDatabases(asideDatabasesPorts);
        },
        // Ciò che sta fuori dal database: export e immagini della giornata in cache (RNF-15), e le
        // notifiche, che Android conserva in chiaro.
        clearFiles: async () => {
          await Promise.all([clearSharedFiles(sharedFilesPorts), clearReminders.current?.()]);
        },
        // scope local: supabase-js toglie la sessione da questo telefono prima della richiesta,
        // anche offline; l'errore restituito riguarda solo la revoca del token sul server, che
        // è un tentativo in più. Conta solo un'eccezione.
        endSession: async () => {
          await supabase.auth.signOut({ scope: 'local' });
        },
      }),
    [gate, userId],
  );

  const value = useMemo(
    () => ({ session, signOut, setWipeGuard, setClearReminders }),
    [session, signOut, setWipeGuard, setClearReminders],
  );
  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}

export function useSession(): SessionState {
  const state = useContext(SessionContext);
  if (state === null) throw new Error('useSession va usato dentro SessionProvider');
  return state;
}
