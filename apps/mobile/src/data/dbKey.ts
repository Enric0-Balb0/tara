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

/**
 * Una chiave esadecimale di 32 byte, o un errore che dice quale chiave (`label`, per esempio
 * "del database") senza mai riportarne il valore: è un segreto.
 */
function assertKey(hex: string, label: string): void {
  if (!KEY_PATTERN.test(hex)) {
    throw new Error(`La chiave ${label} non è valida (attesi 64 caratteri esadecimali).`);
  }
}

/**
 * La chiave salvata nella voce `item`, o null se non ce n'è. Un errore del SecureStore
 * arriva al chiamante: "non riesco a leggere" non vuol dire "non c'è", e una chiave nuova
 * renderebbe illeggibile quello che la vecchia ha cifrato. Anche una chiave rovinata è un
 * errore, mai sostituita in silenzio.
 */
export async function readStoredKey(
  store: KeyStore,
  item: string,
  label: string,
): Promise<string | null> {
  const value = await store.getItemAsync(item);
  if (value === null) return null;
  assertKey(value, label);
  return value;
}

/**
 * Genera una chiave nuova, la salva nella voce `item` e la rilegge: restituisce solo una
 * chiave che il SecureStore ha davvero conservato, perché cifrare con una chiave persa vuol
 * dire perdere i dati.
 */
export async function createStoredKey(
  store: KeyStore,
  item: string,
  generateHex: () => Promise<string>,
  label: string,
): Promise<string> {
  const hex = await generateHex();
  assertKey(hex, label);
  await store.setItemAsync(item, hex);
  if ((await store.getItemAsync(item)) !== hex) {
    throw new Error(`La chiave ${label} non ha superato la rilettura dal SecureStore.`);
  }
  return hex;
}

const DB_LABEL = 'del database';

/** La chiave del database salvata, o null: vedi `readStoredKey`. */
export function readDbKey(store: KeyStore): Promise<string | null> {
  return readStoredKey(store, DB_KEY_ITEM, DB_LABEL);
}

/** Una chiave del database nuova da 32 byte casuali, salvata e riletta: vedi `createStoredKey`. */
export function createDbKey(
  store: KeyStore,
  randomBytes: (byteCount: number) => Promise<Uint8Array>,
): Promise<string> {
  return createStoredKey(
    store,
    DB_KEY_ITEM,
    async () =>
      Array.from(await randomBytes(KEY_BYTES), (byte) => byte.toString(16).padStart(2, '0')).join(
        '',
      ),
    DB_LABEL,
  );
}

/**
 * Il letterale SQLCipher della chiave grezza (`"x'…'"`): niente derivazione PBKDF2, così
 * aprire le connessioni in più delle transazioni costa poco. Serve anche per
 * `ATTACH … KEY`. La validazione impedisce di iniettare SQL.
 */
export function keyLiteral(hex: string): string {
  assertKey(hex, DB_LABEL);
  return `"x'${hex}'"`;
}

/** La pragma da eseguire come prima istruzione su ogni connessione al database cifrato. */
export function keyPragma(hex: string): string {
  return `PRAGMA key = ${keyLiteral(hex)}`;
}
