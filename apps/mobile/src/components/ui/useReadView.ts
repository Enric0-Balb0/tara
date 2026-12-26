import { useCallback, useEffect, useState } from 'react';

import { isWaiting, readView } from '@/domain/readView';
import { WAIT_WORDS_MS } from '@/theme/motion';

/**
 * Che cosa mostrare di una lettura (`src/domain/readView.ts`). `wanted` è ciò che si vuole
 * vedere, per esempio il giorno nel titolo: chi legge chiama `succeed` insieme ai dati nuovi, o
 * `fail`, con il valore per cui ha letto.
 */
export function useReadView(wanted: string) {
  const [loaded, setLoaded] = useState<string | undefined>(undefined);
  const [failed, setFailed] = useState<string | undefined>(undefined);
  const [retrying, setRetrying] = useState(false);
  const [late, setLate] = useState(false);
  const state = { wanted, loaded, failed, retrying };
  const waiting = isWaiting(state);

  // Conta l'attesa tutta intera: passando in fretta a un altro giorno le parole restano.
  useEffect(() => {
    if (!waiting) return undefined;
    const timer = setTimeout(() => setLate(true), WAIT_WORDS_MS);
    return () => {
      clearTimeout(timer);
      setLate(false);
    };
  }, [waiting]);

  const succeed = useCallback((read: string) => {
    setLoaded(read);
    setFailed(undefined);
  }, []);
  const fail = useCallback((read: string) => setFailed(read), []);
  const retry = useCallback(async (read: () => Promise<void>) => {
    setRetrying(true);
    try {
      await read();
    } finally {
      setRetrying(false);
    }
  }, []);

  return { view: readView(state, late), loaded, succeed, fail, retry };
}
