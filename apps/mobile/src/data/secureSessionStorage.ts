/**
 * Sessione di Supabase Auth cifrata sul telefono (RNF-15). Il localStorage di expo-sqlite
 * vive in un database suo, aperto senza chiave: resta in chiaro anche con SQLCipher, quindi
 * la sessione si cifra qui con AES-256-GCM. La chiave è nel SecureStore (`tara.session.key`),
 * creata una volta e riletta prima di usarla. Ogni voce resta sotto lo stesso nome
 * (`tara-auth`) con il valore `enc1:` + base64(iv | testo cifrato | tag).
 *
 * Una voce senza prefisso è la sessione in chiaro di prima: alla lettura si cifra e si
 * sovrascrive sul posto con una sola scrittura, così chi era dentro resta dentro. Una voce
 * che non si decifra vale null e si toglie: al peggio si rientra.
 *
 * kv, SecureStore e cifrario arrivano da fuori: i test usano finti e AES-GCM di Node, l'app
 * il localStorage, `secureStore.ts` e `sessionCipher.ts`.
 */
import type { KeyStore } from './dbKey';

/** Nome della voce nel SecureStore. */
export const SESSION_KEY_ITEM = 'tara.session.key';

const PREFIX = 'enc1:';
const KEY_PATTERN = /^[0-9a-f]{64}$/;

/** La parte sincrona del localStorage di expo-sqlite che serve. */
export interface KeyValueStore {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

/** AES-256-GCM con chiave esadecimale; il testo cifrato è base64(iv 12 | dati | tag 16). */
export interface SessionCipher {
  generateKeyHex(): Promise<string>;
  encrypt(keyHex: string, plaintext: Uint8Array): Promise<string>;
  decrypt(keyHex: string, combinedBase64: string): Promise<Uint8Array>;
}

export interface SecureSessionPorts {
  kv: KeyValueStore;
  keyStore: KeyStore;
  cipher: SessionCipher;
}

/** Compatibile con lo `storage` di supabase-js, più `load` e `peek` per l'avvio. */
export interface SecureSessionStorage {
  /** Legge, decifra (o migra) le voci indicate e le tiene in memoria per `peek`. */
  load(keys: string[]): Promise<void>;
  /** Lettura sincrona dalla memoria: null finché `load` non ha letto la voce. */
  peek(key: string): string | null;
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<void>;
  removeItem(key: string): Promise<void>;
}

function assertKey(hex: string): void {
  if (!KEY_PATTERN.test(hex)) {
    // Mai il valore nel messaggio: è un segreto.
    throw new Error('La chiave della sessione non è valida (attesi 64 caratteri esadecimali).');
  }
}

export function createSecureSessionStorage(ports: SecureSessionPorts): SecureSessionStorage {
  const { kv, keyStore, cipher } = ports;
  const encoder = new TextEncoder();
  const decoder = new TextDecoder();
  /** Valori in chiaro già letti o scritti; null vuol dire "voce assente". */
  const cache = new Map<string, string | null>();
  const reading = new Map<string, Promise<string | null>>();
  let keyPromise: Promise<string> | null = null;
  /** Catena che mette in fila letture e scritture del kv, nell'ordine delle chiamate. */
  let queue: Promise<unknown> = Promise.resolve();

  /**
   * La chiave salvata, o una nuova salvata e riletta: mai cifrare con una chiave che il
   * SecureStore non ha conservato. Un errore di lettura arriva al chiamante ("non riesco a
   * leggere" non vuol dire "non c'è"); la volta dopo si riprova da capo.
   */
  async function resolveKey(): Promise<string> {
    const stored = await keyStore.getItemAsync(SESSION_KEY_ITEM);
    if (stored !== null) {
      assertKey(stored);
      return stored;
    }
    const created = await cipher.generateKeyHex();
    assertKey(created);
    await keyStore.setItemAsync(SESSION_KEY_ITEM, created);
    if ((await keyStore.getItemAsync(SESSION_KEY_ITEM)) !== created) {
      throw new Error('La chiave della sessione non ha superato la rilettura dal SecureStore.');
    }
    return created;
  }

  function sessionKey(): Promise<string> {
    keyPromise ??= resolveKey().catch((error: unknown) => {
      keyPromise = null;
      throw error;
    });
    return keyPromise;
  }

  /** Accoda un'operazione sul kv; un suo errore arriva solo a chi l'ha chiesta. */
  function enqueue<T>(task: () => Promise<T>): Promise<T> {
    const run = queue.then(task);
    queue = run.catch(() => undefined);
    return run;
  }

  async function encrypt(key: string, value: string): Promise<string> {
    return PREFIX + (await cipher.encrypt(key, encoder.encode(value)));
  }

  /** Legge una voce dal kv: decifra, migra quella in chiaro, toglie quella illeggibile. */
  async function readFromKv(name: string, key: string): Promise<string | null> {
    const raw = kv.getItem(name);
    if (raw === null) return null;
    if (!raw.startsWith(PREFIX)) {
      // Sessione in chiaro di prima: una sola scrittura la sostituisce con quella cifrata.
      kv.setItem(name, await encrypt(key, raw));
      return raw;
    }
    try {
      return decoder.decode(await cipher.decrypt(key, raw.slice(PREFIX.length)));
    } catch {
      kv.removeItem(name);
      return null;
    }
  }

  function readOnce(name: string, key: string): Promise<string | null> {
    const pending = reading.get(name);
    if (pending !== undefined) return pending;
    const read = enqueue(() => readFromKv(name, key))
      .then((value) => {
        // Una scrittura arrivata durante la lettura è più recente: vince lei.
        if (!cache.has(name)) cache.set(name, value);
        return cache.get(name) ?? null;
      })
      .finally(() => reading.delete(name));
    reading.set(name, read);
    return read;
  }

  return {
    async load(keys) {
      const key = await sessionKey();
      await Promise.all(keys.filter((name) => !cache.has(name)).map((name) => readOnce(name, key)));
    },

    peek(name) {
      return cache.get(name) ?? null;
    },

    async getItem(name) {
      const key = await sessionKey();
      if (cache.has(name)) return cache.get(name) ?? null;
      return readOnce(name, key);
    },

    setItem(name, value) {
      cache.set(name, value);
      return enqueue(async () => {
        const key = await sessionKey();
        kv.setItem(name, await encrypt(key, value));
      });
    },

    removeItem(name) {
      cache.set(name, null);
      return enqueue(async () => {
        kv.removeItem(name);
      });
    },
  };
}
