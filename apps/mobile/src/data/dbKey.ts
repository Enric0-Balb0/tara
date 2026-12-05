/**
 * Chiave del database cifrato sul telefono (RNF-15): 32 byte casuali, salvati in
 * esadecimale nel SecureStore (Keychain su iOS, Keystore su Android). SecureStore e
 * generatore casuale arrivano da fuori, così i test usano dei finti; la colla vera è in
 * `secureStore.ts`.
 */

/** Nome della voce nel SecureStore. */
export const DB_KEY_ITEM = 'tara.db.key';

const KEY_BYTES = 32;
const KEY_PATTERN = /^[0-9a-f]{64}$/;

/** La parte di expo-secure-store che serve, già configurata con l'accessibilità giusta. */
export interface KeyStore {
  getItemAsync(key: string): Promise<string | null>;
  setItemAsync(key: string, value: string): Promise<void>;
}

function assertKey(hex: string): void {
  if (!KEY_PATTERN.test(hex)) {
    // Mai il valore nel messaggio: è un segreto.
    throw new Error('La chiave del database non è valida (attesi 64 caratteri esadecimali).');
  }
}

/**
 * La chiave salvata, o null se non ce n'è. Un errore del SecureStore arriva al chiamante:
 * "non riesco a leggere" non vuol dire "non c'è", e una chiave nuova renderebbe il
 * database illeggibile. Anche una chiave rovinata è un errore, mai sostituita in silenzio.
 */
export async function readDbKey(store: KeyStore): Promise<string | null> {
  const value = await store.getItemAsync(DB_KEY_ITEM);
  if (value === null) return null;
  assertKey(value);
  return value;
}

/**
 * Genera una chiave nuova, la salva e la rilegge: restituisce solo una chiave che il
 * SecureStore ha davvero conservato, perché cifrare con una chiave persa vuol dire perdere
 * i dati.
 */
export async function createDbKey(
  store: KeyStore,
  randomBytes: (byteCount: number) => Promise<Uint8Array>,
): Promise<string> {
  const bytes = await randomBytes(KEY_BYTES);
  const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
  assertKey(hex);
  await store.setItemAsync(DB_KEY_ITEM, hex);
  if ((await store.getItemAsync(DB_KEY_ITEM)) !== hex) {
    throw new Error('La chiave del database non ha superato la rilettura dal SecureStore.');
  }
  return hex;
}

/**
 * Il letterale SQLCipher della chiave grezza (`"x'…'"`): niente derivazione PBKDF2, così
 * aprire le connessioni in più delle transazioni costa poco. Serve anche per
 * `ATTACH … KEY`. La validazione impedisce di iniettare SQL.
 */
export function keyLiteral(hex: string): string {
  assertKey(hex);
  return `"x'${hex}'"`;
}

/** La pragma da eseguire come prima istruzione su ogni connessione al database cifrato. */
export function keyPragma(hex: string): string {
  return `PRAGMA key = ${keyLiteral(hex)}`;
}
