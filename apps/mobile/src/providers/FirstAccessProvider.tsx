import { createContext, type ReactNode, useCallback, useContext, useMemo, useState } from 'react';

import { useDatabase } from './DatabaseProvider';
import { type FirstAccessState, firstAccessNeeded, syncFirstAccess } from '@/data/firstAccess';
import { useSession } from './SessionProvider';

interface FirstAccessValue extends Pick<FirstAccessState, 'needed' | 'landing'> {
  /**
   * Ricontrolla se serve: lo chiama Oggi quando il ripristino che aspettava riesce, e il
   * questionario quando la sincronizzazione porta altri dati.
   */
  check: () => void;
  /** Il questionario è finito o saltato: si apre l'app, su Oggi o su `landing`. */
  leave: (landing?: '/piano') => void;
}

const FirstAccessContext = createContext<FirstAccessValue | null>(null);

/**
 * Il primo accesso guidato (RF-160) dell'utente che ha fatto l'accesso: se serve lo decide
 * `firstAccess.ts`, letto in modo sincrono come il consenso. Compare solo all'avvio dell'app, o
 * quando riesce il ripristino che Oggi sta aspettando: se riesce più tardi, o con l'utente già
 * altrove, al prossimo avvio.
 */
export function FirstAccessProvider({ children }: { children: ReactNode }) {
  const db = useDatabase();
  const { session } = useSession();
  const userId = session?.user.id ?? null;
  const read = useCallback((id: string) => firstAccessNeeded(db, id), [db]);
  const [state, setState] = useState<FirstAccessState>(() =>
    syncFirstAccess({ userId: null, needed: false, landing: null }, userId, read),
  );

  // Un altro utente (o nessuno): si rilegge subito, nello stesso render (firstAccess.ts).
  const current = syncFirstAccess(state, userId, read);
  if (current !== state) setState(current);
  const { needed, landing } = current;

  const check = useCallback(() => {
    if (userId === null) return;
    setState({ userId, needed: firstAccessNeeded(db, userId), landing: null });
  }, [db, userId]);

  const leave = useCallback(
    (to?: '/piano') => setState({ userId, needed: false, landing: to ?? null }),
    [userId],
  );

  const value = useMemo(
    () => ({ needed, landing, check, leave }),
    [needed, landing, check, leave],
  );
  return <FirstAccessContext.Provider value={value}>{children}</FirstAccessContext.Provider>;
}

export function useFirstAccess(): FirstAccessValue {
  const value = useContext(FirstAccessContext);
  if (value === null) throw new Error('useFirstAccess va usato dentro FirstAccessProvider');
  return value;
}
