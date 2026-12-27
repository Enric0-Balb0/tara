/**
 * La catena di ricerca di un barcode (RF-10): prima il catalogo personale (sul telefono, senza
 * rete), poi Open Food Facts; se non c'è si apre il form vuoto con il barcode già scritto. La
 * foto dell'etichetta arriva con l'AI.
 */

import { normalizeBarcode } from '@/domain/barcode';
import type { OffProduct } from '@/domain/offProduct';

import { foodByBarcode } from './foodsStore';
import type { LookupResult } from './productLookup';
import type { SqlDatabase } from './database/sql';

export type EmptyReason = 'not_found' | 'unavailable' | 'unauthorized';

export type BarcodeOutcome =
  | { kind: 'own'; foodId: string }
  | { kind: 'product'; barcode: string; product: OffProduct }
  | { kind: 'empty'; barcode: string; reason: EmptyReason }
  | { kind: 'invalid' };

export async function resolveBarcode(
  db: SqlDatabase,
  userId: string,
  raw: string,
  find: (barcode: string) => Promise<LookupResult>,
): Promise<BarcodeOutcome> {
  const barcode = normalizeBarcode(raw);
  if (barcode === null) return { kind: 'invalid' };
  const own = await foodByBarcode(db, userId, barcode);
  if (own !== null) return { kind: 'own', foodId: own.id };
  const result = await find(barcode);
  if (result.kind === 'found') return { kind: 'product', barcode, product: result.product };
  return { kind: 'empty', barcode, reason: result.kind };
}

/** «Riprova» nel form: solo se la ricerca non è riuscita. «Non trovato» è già una risposta. */
export function canRetry(reason: EmptyReason): boolean {
  return reason !== 'not_found';
}

/** L'esito passato da una schermata all'altra, se è uno di quelli previsti. */
export function parseEmptyReason(value: string | undefined): EmptyReason | null {
  return value === 'not_found' || value === 'unavailable' || value === 'unauthorized'
    ? value
    : null;
}

/** Il messaggio sopra il form vuoto, secondo perché non c'è un prodotto da precompilare. */
export function emptyFormNotice(reason: EmptyReason): string {
  switch (reason) {
    case 'not_found':
      return "Prodotto non trovato. Inserisci i valori dell’etichetta.";
    case 'unauthorized':
      return "Per cercare il prodotto accedi di nuovo, oppure inserisci i valori dell’etichetta.";
    case 'unavailable':
      return "Ricerca del prodotto non riuscita. Riprova o inserisci i valori dell’etichetta.";
  }
}

/** La domanda prima di sostituire ciò che è già scritto; `what` è il soggetto, plurale. */
export function replacePrompt(
  name: string | null,
  what: string,
): { title: string; message: string } {
  return {
    title: `Sostituire ${what.charAt(0).toLowerCase()}${what.slice(1)}?`,
    message: `Prodotto trovato${name === null ? '' : `: ${name}`}. ${what} verranno sostituiti.`,
  };
}

/** Per la scheda dell'integratore (RF-80): nome e marca, o perché vanno inseriti a mano. */
export function supplementParams(barcode: string, result: LookupResult): Record<string, string> {
  if (result.kind === 'found' && result.product.name !== null) {
    return { nome: result.product.name, marca: result.product.brand ?? '' };
  }
  const reason = result.kind === 'found' ? 'not_found' : result.kind;
  // Il codice serve solo a ripetere la ricerca: un integratore non lo salva.
  return { esito: reason, ...(canRetry(reason) ? { codice: barcode } : {}) };
}

/** Il messaggio sopra la scheda vuota dell'integratore. */
export function supplementNotice(reason: EmptyReason): string {
  return canRetry(reason)
    ? 'Ricerca del prodotto non riuscita. Riprova o inserisci nome e marca dalla confezione.'
    : 'Nessun nome per questo codice. Inserisci nome e marca dalla confezione.';
}
