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

/** Il messaggio sopra il form vuoto, secondo perché non c'è un prodotto da precompilare. */
export function emptyFormNotice(reason: EmptyReason): string {
  switch (reason) {
    case 'not_found':
      return "Prodotto non trovato. Inserisci i valori dell’etichetta.";
    case 'unauthorized':
      return "Per cercare il prodotto accedi di nuovo, oppure inserisci i valori dell’etichetta.";
    case 'unavailable':
      return "Open Food Facts non disponibile. Inserisci i valori dell’etichetta.";
  }
}
