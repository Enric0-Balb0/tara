import Constants from 'expo-constants';
import { createContext, type ReactNode, useCallback, useContext, useMemo, useState } from 'react';

import { type ConsentRow, CURRENT_POLICY_VERSION, needsConsent } from '@/domain/consent';

import { refreshConsent, syncConsent } from '@/data/account/consentGate';
import { grantConsent, latestConsent, revokeConsent } from '@/data/account/consentStore';
import { useDatabase } from './DatabaseProvider';
import { useSession } from './SessionProvider';

interface ConsentState {
  /** L'ultimo consenso dell'utente che ha fatto l'accesso, o null. */
  latest: ConsentRow | null;
  /** true se, dopo l'accesso, l'app deve mostrare solo la schermata del consenso. */
  needed: boolean;
  grant: () => Promise<void>;
  revoke: () => Promise<void>;
  /** Rilegge il consenso: la sincronizzazione può aver portato una revoca fatta altrove. */
  refresh: () => void;
}

const ConsentContext = createContext<ConsentState | null>(null);

/**
 * Consenso ai dati di salute dell'utente che ha fatto l'accesso (RNF-09a). Si legge in modo
 * sincrono, come la sessione: la guardia di `_layout.tsx` sa subito se aprire l'app o la
 * schermata del consenso, senza mostrare Oggi per un istante. Si rilegge quando cambia
 * l'utente, dopo ogni consenso o revoca e alla fine di ogni giro di sincronizzazione.
 */
export function ConsentProvider({ children }: { children: ReactNode }) {
  const db = useDatabase();
  const { session } = useSession();
  const userId = session?.user.id ?? null;
  const read = useCallback(
    (id: string | null) => (id === null ? null : latestConsent(db, id)),
    [db],
  );
  const [state, setState] = useState(() => ({ userId, latest: read(userId) }));

  // Un altro utente (o nessuno): si rilegge subito, nello stesso render (consentGate.ts).
  const current = syncConsent(state, userId, read);
  if (current !== state) setState(current);
  const latest = current.latest;

  const grant = useCallback(async () => {
    if (userId === null) return;
    await grantConsent(db, userId, new Date(), Constants.expoConfig?.version ?? null);
    setState({ userId, latest: read(userId) });
  }, [db, read, userId]);

  const revoke = useCallback(async () => {
    if (userId === null) return;
    await revokeConsent(db, userId, new Date());
    setState({ userId, latest: read(userId) });
  }, [db, read, userId]);

  const refresh = useCallback(() => setState((shown) => refreshConsent(shown, read)), [read]);

  const value = useMemo(
    () => ({
      latest,
      needed: needsConsent(latest, CURRENT_POLICY_VERSION),
      grant,
      revoke,
      refresh,
    }),
    [latest, grant, revoke, refresh],
  );
  return <ConsentContext.Provider value={value}>{children}</ConsentContext.Provider>;
}

export function useConsent(): ConsentState {
  const state = useContext(ConsentContext);
  if (state === null) throw new Error('useConsent va usato dentro ConsentProvider');
  return state;
}
