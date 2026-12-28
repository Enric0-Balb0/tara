import { useCallback, useEffect, useRef, useState } from 'react';

import { API_URL } from '@/config';
import { freshAccessToken } from '@/data/account/accountDeletion';
import { supabase } from '@/data/account/supabase';
import type { EmptyReason } from '@/data/barcodeChain';
import { lookupProduct, type LookupResult } from '@/data/productLookup';
import {
  createProductRetry,
  type ProductRetry,
  type ProductRetryDeps,
  type RetryState,
} from '@/data/productRetry';

/** Il prodotto di un codice a barre, chiesto al backend con la sessione di adesso. */
export function findProduct(barcode: string, signal: AbortSignal): Promise<LookupResult> {
  return lookupProduct(barcode, {
    apiUrl: API_URL,
    getToken: () => freshAccessToken(() => supabase.auth.getSession()),
    signal,
  });
}

/**
 * "Riprova" in un form aperto dallo scanner (RF-10): ripete la ricerca dello stesso codice.
 * `reason` è l'esito dello scanner, null se il form non arriva da una ricerca senza prodotto.
 * Uscendo la ricerca si ferma; chi salva la ferma con `stop`.
 */
export function useProductRetry(
  barcode: string | undefined,
  reason: EmptyReason | null,
  handlers: Pick<ProductRetryDeps, 'accepts' | 'onFound'>,
) {
  const [state, setState] = useState<RetryState | null>(reason);
  const running = useRef<ProductRetry | null>(null);
  // La risposta arriva dopo: vale il form di quel momento, non quello del tocco.
  const latest = useRef(handlers);
  useEffect(() => {
    latest.current = handlers;
  });
  useEffect(() => () => running.current?.stop(), []);

  const retry = useCallback(() => {
    if (barcode === undefined || reason === null) return;
    running.current ??= createProductRetry(reason, {
      find: (signal) => findProduct(barcode, signal),
      onState: setState,
      accepts: (product) => latest.current.accepts?.(product) ?? true,
      onFound: (product) => latest.current.onFound(product),
    });
    void running.current.start();
  }, [barcode, reason]);
  const stop = useCallback(() => running.current?.stop(), []);
  return { state, retry: barcode === undefined ? undefined : retry, stop };
}
