/**
 * Ripetere dal form la ricerca di un prodotto che non è riuscita (RF-10), senza React: una ricerca
 * per volta, e dopo `stop` (si esce o si salva) una risposta in ritardo non tocca più niente.
 */

import type { OffProduct } from '@/domain/offProduct';

import type { EmptyReason } from './barcodeChain';
import type { LookupResult } from './productLookup';

export type RetryState = 'searching' | 'found' | EmptyReason;

export interface ProductRetryDeps {
  find: (signal: AbortSignal) => Promise<LookupResult>;
  /** Falso se il prodotto trovato non serve a questo form: vale come non trovato. */
  accepts?: (product: OffProduct) => boolean;
  onState: (state: RetryState) => void;
  onFound: (product: OffProduct) => void;
}

export interface ProductRetry {
  start: () => Promise<void>;
  stop: () => void;
}

/** `reason`: perché la ricerca di partenza non ha dato un prodotto. */
export function createProductRetry(
  reason: EmptyReason,
  { find, accepts = () => true, onState, onFound }: ProductRetryDeps,
): ProductRetry {
  let settled: RetryState = reason;
  let running: AbortController | null = null;

  return {
    async start() {
      if (running !== null) return;
      const search = new AbortController();
      running = search;
      onState('searching');
      const result = await find(search.signal);
      if (search.signal.aborted) return;
      running = null;
      const product = result.kind === 'found' && accepts(result.product) ? result.product : null;
      settled = result.kind === 'found' && product === null ? 'not_found' : result.kind;
      onState(settled);
      if (product !== null) onFound(product);
    },
    stop() {
      if (running === null) return;
      running.abort();
      running = null;
      onState(settled);
    },
  };
}
