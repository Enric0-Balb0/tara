/**
 * Lo stato della cifratura dei dati sul telefono (RNF-15), come lo vede l'utente: la riga in
 * Privacy e consensi e l'avviso, una volta, quando la chiave è andata persa. Logica pura;
 * l'esito arriva da `prepareDatabase` (`dbEncryption.ts`) attraverso `DatabaseProvider`.
 */
import type { PrepareOutcome } from './dbEncryption';

export const ENCRYPTED_LABEL = 'Dati sul dispositivo: cifrati';
export const PLAINTEXT_LABEL = 'Dati sul dispositivo: non ancora cifrati (nuovo tentativo al prossimo avvio)';

/**
 * La riga di stato. Solo il ripiego apre il database in chiaro; negli altri esiti, anche con
 * la chiave persa, il database aperto è cifrato con la chiave in uso.
 */
export function encryptionStatusLabel(outcome: PrepareOutcome): string {
  return outcome === 'plaintext-fallback' ? PLAINTEXT_LABEL : ENCRYPTED_LABEL;
}

/** L'avviso da mostrare dopo l'avvio, o null se non serve. */
export function bootNotice(outcome: PrepareOutcome): { title: string; message: string } | null {
  if (outcome !== 'key-lost') return null;
  return {
    title: 'Impossibile aprire i dati precedenti',
    message:
      'I dati cifrati sul dispositivo non sono più leggibili. Il vecchio file viene conservato, ' +
      'ma Tara riparte senza dati.',
  };
}
