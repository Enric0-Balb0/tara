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
import { Alert, AppState } from 'react-native';

import { API_URL } from '@/config';
import { UNSENT_PROMPT } from '@/domain/syncText';

import { useConsent } from './ConsentProvider';
import { useDatabase } from './DatabaseProvider';
import { refreshStaleRecipes } from '@/data/recipesStore';
import { refreshProductGroups } from '@/data/productGroups';
import { lookupProduct } from '@/data/productLookup';
import { signOutFailure } from '@/data/account/session';
import { useSession } from './SessionProvider';
import { supabase } from '@/data/account/supabase';
import { type SyncOutcome, syncStatus, syncWithConsent } from '@/data/sync/syncEngine';
import { pendingCount } from '@/data/sync/syncOutbox';
import {
  createSyncScheduler,
  signOutProtectingChanges,
  type SyncScheduler,
  type SyncState,
} from '@/data/sync/syncScheduler';

interface SyncContextValue {
  state: SyncState;
  /** "Sincronizza ora": un giro adesso, o quello in corso. */
  syncNow: () => Promise<SyncOutcome>;
  /** Una scrittura locale: un giro parte 10 s dopo l'ultima. */
  notifyWrite: () => void;
  /**
   * "Esci e cancella i dati dal dispositivo" con le modifiche in coda protette: prima un
   * giro, poi, se resta qualcosa, l'avviso con "Riprova", "Esci lo stesso" e "Annulla".
   * `leave` fa l'uscita vera e propria.
   */
  signOutAndWipe: (leave: () => Promise<void>) => Promise<void>;
}

const IDLE: SyncState = {
  phase: 'idle',
  lastSuccessAt: null,
  pending: 0,
  rejected: 0,
  lastFailure: null,
};

/** Dopo un giro riuscito il server è sveglio: chi non risponde presto si lascia a un altro giorno. */
const PRODUCT_TIMEOUT_MS = 20_000;

const SyncContext = createContext<SyncContextValue | null>(null);

/** Chiede all'utente cosa fare delle modifiche non inviate (spec 6.13). */
function askUnsent(message: string): Promise<'retry' | 'leave' | 'stay'> {
  return new Promise((resolve) => {
    Alert.alert(
      UNSENT_PROMPT.title,
      message,
      [
        { text: UNSENT_PROMPT.stay, style: 'cancel', onPress: () => resolve('stay') },
        { text: UNSENT_PROMPT.retry, onPress: () => resolve('retry') },
        { text: UNSENT_PROMPT.leave, style: 'destructive', onPress: () => resolve('leave') },
      ],
      { cancelable: true, onDismiss: () => resolve('stay') },
    );
  });
}

/**
 * Sincronizzazione dell'utente che ha fatto l'accesso (RNF-03): un `SyncScheduler` per utente,
 * legato al primo piano (`AppState`), al consenso e al rinnovo della sessione. Le scritture
 * si notano controllando la coda ogni 10 s in primo piano (`syncScheduler.ts`).
 *
 * All'avvio, con o senza sessione, riprova il ricalcolo delle ricette rimasto in sospeso
 * (spec 6.12); il primo giro parte dopo. Si registra come guardia della pulizia in
 * `SessionProvider`: "Esci e cancella", l'eliminazione dell'account e l'account eliminato
 * altrove aspettano il giro in corso prima di cancellare.
 */
export function SyncProvider({ children }: { children: ReactNode }) {
  const db = useDatabase();
  const { session, signOut, setWipeGuard } = useSession();
  const { latest, needed, refresh: refreshConsent } = useConsent();
  const userId = session?.user.id ?? null;
  const [state, setState] = useState<SyncState>(IDLE);
  const scheduler = useRef<SyncScheduler | null>(null);
  const startup = useRef<Promise<void> | null>(null);
  // signOut cambia a ogni sessione: lo scheduler legge sempre l'ultimo.
  const signOutRef = useRef(signOut);
  // Chi chiede un giro prima che lo scheduler esista aspetta che nasca: Oggi monta insieme al
  // provider e i suoi effetti girano prima di questi, ma il ripristino vuole il primo giro.
  const hasUser = useRef(userId !== null);
  const waiting = useRef<((created: SyncScheduler | null) => void)[]>([]);

  useEffect(() => {
    signOutRef.current = signOut;
  }, [signOut]);

  // Una volta per avvio, prima del primo giro (gli effetti girano in quest'ordine).
  useEffect(() => {
    startup.current ??= refreshStaleRecipes(db);
  }, [db]);

  useEffect(() => {
    hasUser.current = userId !== null;
    if (userId === null) {
      for (const resolve of waiting.current.splice(0)) resolve(null);
      return;
    }
    const getToken = async () => {
      try {
        const { data } = await supabase.auth.getSession();
        const current = data.session;
        // Un altro utente, o nessuno: il giro di `userId` si ferma senza scrivere.
        return current !== null && current.user.id === userId ? current.access_token : null;
      } catch {
        return null;
      }
    };
    // Le categorie dei prodotti inseriti prima che il server le mandasse (RF-05): dopo il giro e
    // senza farlo aspettare; uscendo o cambiando utente si ferma.
    const products = new AbortController();
    const refreshGroups = () =>
      refreshProductGroups(db, userId, {
        find: (barcode, signal) =>
          lookupProduct(barcode, { apiUrl: API_URL, getToken, timeoutMs: PRODUCT_TIMEOUT_MS, signal }),
        now: () => new Date(),
        signal: products.signal,
      }).catch((error: unknown) => console.error('Categorie dei prodotti non aggiornate', error));
    const created = createSyncScheduler({
      run: async () => {
        await startup.current;
        // Senza consenso su questo telefono solo le righe di consenso (spec 6.9): il consenso
        // si legge dal database a ogni giro, la stessa fonte di `ConsentProvider`.
        try {
          const outcome = await syncWithConsent(db, {
            userId,
            getToken,
            apiUrl: API_URL,
            now: () => new Date(),
          });
          if (outcome.kind === 'ok') void refreshGroups();
          return outcome;
        } finally {
          // Una revoca fatta su un altro telefono riporta subito alla schermata del consenso.
          refreshConsent();
        }
      },
      status: () => syncStatus(db, userId),
      onGone: async (message) => {
        try {
          await signOutRef.current({ wipe: true });
          Alert.alert(message, 'I tuoi dati sono stati cancellati dal dispositivo.');
        } catch (error) {
          console.error('Uscita dopo un account eliminato non riuscita', error);
          const { title, message: detail } = signOutFailure(error);
          Alert.alert(title, detail);
        }
      },
      onChange: setState,
    });
    scheduler.current = created;
    for (const resolve of waiting.current.splice(0)) resolve(created);
    setWipeGuard((task) => created.exclusive(task));
    created.start();
    if (AppState.currentState !== 'active') created.setForeground(false);
    const subscription = AppState.addEventListener('change', (next) => {
      created.setForeground(next === 'active');
    });
    return () => {
      subscription.remove();
      products.abort();
      created.dispose();
      setWipeGuard(null);
      scheduler.current = null;
      setState(IDLE);
    };
  }, [db, userId, setWipeGuard, refreshConsent]);

  // Consenso di nuovo attivo (dato adesso o mai revocato): dopo un 403 si riparte.
  useEffect(() => {
    if (!needed) scheduler.current?.consentActive();
  }, [latest, needed]);

  // Token rinnovato: dopo un `unauthorized` si riparte.
  const accessToken = session?.access_token ?? null;
  useEffect(() => {
    if (accessToken !== null) scheduler.current?.sessionRefreshed();
  }, [accessToken]);

  const syncNow = useCallback(async (): Promise<SyncOutcome> => {
    const current =
      scheduler.current ??
      (hasUser.current
        ? await new Promise<SyncScheduler | null>((resolve) => waiting.current.push(resolve))
        : null);
    return current?.syncNow() ?? { kind: 'failed', reason: 'unauthorized' };
  }, []);
  const notifyWrite = useCallback(() => scheduler.current?.notifyWrite(), []);
  const signOutAndWipe = useCallback(
    (leave: () => Promise<void>) =>
      userId === null
        ? leave()
        : signOutProtectingChanges({
            pending: () => pendingCount(db, userId),
            syncNow,
            ask: askUnsent,
            leave,
          }),
    [db, userId, syncNow],
  );

  const value = useMemo(
    () => ({ state, syncNow, notifyWrite, signOutAndWipe }),
    [state, syncNow, notifyWrite, signOutAndWipe],
  );
  return <SyncContext.Provider value={value}>{children}</SyncContext.Provider>;
}

export function useSync(): SyncContextValue {
  const value = useContext(SyncContext);
  if (value === null) throw new Error('useSync va usato dentro SyncProvider');
  return value;
}
