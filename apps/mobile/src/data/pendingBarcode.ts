/**
 * Il barcode letto dallo scanner quando lo si apre dal form del nuovo alimento ("Aggiungi il
 * codice a barre"): lo scanner lo lascia qui e torna indietro, il form lo prende al ritorno.
 * Un parametro di rotta non basta, perché tornando indietro il form non si ricrea.
 */

let pending: string | null = null;

export function setPendingBarcode(barcode: string): void {
  pending = barcode;
}

/** Il codice in attesa, una volta sola. */
export function takePendingBarcode(): string | null {
  const barcode = pending;
  pending = null;
  return barcode;
}
