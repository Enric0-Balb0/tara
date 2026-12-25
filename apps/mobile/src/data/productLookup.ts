/**
 * `GET /v1/products/{barcode}` (RF-10): il prodotto di Open Food Facts attraverso il backend.
 * Il backend su Render Free può impiegare una cinquantina di secondi a svegliarsi: si aspetta
 * al più `LOOKUP_TIMEOUT_MS`, poi si passa al form vuoto (l'inserimento a mano non dipende
 * dalla rete). Il token si legge al momento della richiesta, come per la cancellazione.
 */

import { type OffProduct, parseProduct } from '@/domain/offProduct';

export const LOOKUP_TIMEOUT_MS = 20_000;

/** Dopo questa attesa si può compilare a mano; prima il pulsante lampeggerebbe. */
export const MANUAL_ENTRY_AFTER_MS = 3_000;

export type LookupResult =
  | { kind: 'found'; product: OffProduct }
  | { kind: 'not_found' }
  | { kind: 'unavailable' }
  | { kind: 'unauthorized' };

export interface LookupDeps {
  apiUrl: string;
  getToken: () => Promise<string | null>;
  fetch?: typeof globalThis.fetch;
  timeoutMs?: number;
  /** Interrompe la ricerca da fuori: si è usciti, o si compila a mano. */
  signal?: AbortSignal;
}

export async function lookupProduct(
  barcode: string,
  { apiUrl, getToken, fetch = globalThis.fetch, timeoutMs = LOOKUP_TIMEOUT_MS, signal }: LookupDeps,
): Promise<LookupResult> {
  if (signal?.aborted) return { kind: 'unavailable' };
  const controller = new AbortController();
  const stop = () => controller.abort();
  const timer = setTimeout(stop, timeoutMs);
  signal?.addEventListener('abort', stop);
  try {
    // Anche la lettura (o il rinnovo) del token sta dentro il tempo massimo.
    const token = await Promise.race([
      getToken(),
      new Promise<never>((_, reject) => {
        controller.signal.addEventListener('abort', () => reject(new Error('timeout')));
      }),
    ]);
    if (token === null) return { kind: 'unauthorized' };
    const response = await fetch(`${apiUrl.replace(/\/+$/, '')}/v1/products/${barcode}`, {
      headers: { Accept: 'application/json', Authorization: `Bearer ${token}` },
      signal: controller.signal,
    });
    if (response.status === 401) return { kind: 'unauthorized' };
    if (response.status === 404) return { kind: 'not_found' };
    if (response.status !== 200) return { kind: 'unavailable' };
    const product = parseProduct(await response.json());
    return product === null ? { kind: 'unavailable' } : { kind: 'found', product };
  } catch {
    // Rete assente, timeout, interruzione o corpo non JSON: per l'utente è lo stesso.
    return { kind: 'unavailable' };
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', stop);
  }
}
