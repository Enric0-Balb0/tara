import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';

import { afterEach, describe, expect, it, vi } from 'vitest';

import type { KeyStore } from '../database/dbKey';
import {
  createSecureSessionStorage,
  type KeyValueStore,
  type SessionCipher,
  SESSION_KEY_ITEM,
} from './secureSessionStorage';

// Chiavi finte a bassa entropia: valide per la forma, e gitleaks non le scambia per segreti.
const KEY = 'ab12'.repeat(16);
const OTHER_KEY = 'cd34'.repeat(16);

const AUTH = 'tara-auth';
const ACCESS_TOKEN = 'token-di-accesso-di-prova';
const SESSION = JSON.stringify({
  access_token: ACCESS_TOKEN,
  refresh_token: 'token-di-rinnovo-di-prova',
  user: { id: 'utente-1', email: 'enrico@example.com' },
});

/** Il localStorage di expo-sqlite in memoria, con le voci in vista per le verifiche. */
function fakeKv(initial: Record<string, string> = {}) {
  const items = new Map(Object.entries(initial));
  const kv: KeyValueStore & { items: Map<string, string> } = {
    items,
    getItem: (key) => items.get(key) ?? null,
    setItem: (key, value) => {
      items.set(key, value);
    },
    removeItem: (key) => {
      items.delete(key);
    },
  };
  return kv;
}

/** Un SecureStore in memoria. */
function fakeKeyStore(initial: Record<string, string> = {}) {
  const items = new Map(Object.entries(initial));
  const store: KeyStore & { items: Map<string, string> } = {
    items,
    getItemAsync: async (key) => items.get(key) ?? null,
    setItemAsync: async (key, value) => {
      items.set(key, value);
    },
  };
  return store;
}

/**
 * AES-256-GCM di Node con lo stesso formato di expo-crypto: iv (12 byte), testo cifrato,
 * tag (16 byte), tutto in base64. La chiave generata è sempre `KEY`, salvo indicazione.
 */
function nodeCipher(generated: string = KEY): SessionCipher & { generated: number } {
  const cipher = {
    generated: 0,
    async generateKeyHex() {
      cipher.generated += 1;
      return generated;
    },
    async encrypt(keyHex: string, plaintext: Uint8Array) {
      const iv = randomBytes(12);
      const aes = createCipheriv('aes-256-gcm', Buffer.from(keyHex, 'hex'), iv);
      const body = Buffer.concat([aes.update(plaintext), aes.final()]);
      return Buffer.concat([iv, body, aes.getAuthTag()]).toString('base64');
    },
    async decrypt(keyHex: string, combined: string) {
      const bytes = Buffer.from(combined, 'base64');
      if (bytes.length < 28) throw new Error('dati cifrati troppo corti');
      const aes = createDecipheriv(
        'aes-256-gcm',
        Buffer.from(keyHex, 'hex'),
        bytes.subarray(0, 12),
      );
      aes.setAuthTag(bytes.subarray(bytes.length - 16));
      return new Uint8Array(
        Buffer.concat([aes.update(bytes.subarray(12, bytes.length - 16)), aes.final()]),
      );
    },
  };
  return cipher;
}

/** Il valore in chiaro di una voce cifrata del kv, per controllare cosa è stato salvato. */
async function decryptRaw(raw: string | undefined, keyHex: string = KEY): Promise<string> {
  expect(raw).toMatch(/^enc1:/);
  const bytes = await nodeCipher().decrypt(keyHex, (raw ?? '').slice('enc1:'.length));
  return new TextDecoder().decode(bytes);
}

function setup(
  options: {
    kv?: Record<string, string>;
    keyStore?: Record<string, string>;
  } = {},
) {
  const kv = fakeKv(options.kv);
  const keyStore = fakeKeyStore(options.keyStore);
  const cipher = nodeCipher();
  const storage = createSecureSessionStorage({ kv, keyStore, cipher });
  return { kv, keyStore, cipher, storage };
}

describe('createSecureSessionStorage: migrazione della sessione in chiaro', () => {
  it('cifra sul posto la sessione in chiaro e la lascia leggibile: si resta dentro', async () => {
    const { kv, storage } = setup({ kv: { [AUTH]: SESSION } });

    await storage.load([AUTH]);

    expect(storage.peek(AUTH)).toBe(SESSION);
    expect(await storage.getItem(AUTH)).toBe(SESSION);
    const raw = kv.items.get(AUTH);
    expect(raw).toMatch(/^enc1:/);
    expect(raw).not.toContain(ACCESS_TOKEN);
    expect(await decryptRaw(raw)).toBe(SESSION);
  });

  it('la sessione migrata si rilegge da una nuova istanza, come al prossimo avvio', async () => {
    const { kv, keyStore, storage } = setup({ kv: { [AUTH]: SESSION } });
    await storage.load([AUTH]);

    const next = createSecureSessionStorage({
      kv,
      keyStore,
      cipher: nodeCipher(),
    });
    await next.load([AUTH]);

    expect(next.peek(AUTH)).toBe(SESSION);
  });

  it('getItem senza load legge e migra la voce al momento', async () => {
    const { kv, storage } = setup({ kv: { [AUTH]: SESSION } });

    expect(await storage.getItem(AUTH)).toBe(SESSION);
    expect(kv.items.get(AUTH)).toMatch(/^enc1:/);
    expect(storage.peek(AUTH)).toBe(SESSION);
  });

  it('una voce che non esiste resta null e non scrive niente', async () => {
    const { kv, storage } = setup();

    await storage.load([AUTH]);

    expect(storage.peek(AUTH)).toBeNull();
    expect(await storage.getItem(AUTH)).toBeNull();
    expect(kv.items.size).toBe(0);
  });
});

describe('createSecureSessionStorage: lettura e scrittura', () => {
  it('peek prima di load dà null, anche se una sessione è salvata', () => {
    const { storage } = setup({ kv: { [AUTH]: SESSION } });
    expect(storage.peek(AUTH)).toBeNull();
  });

  it('andata e ritorno: setItem salva cifrato, getItem restituisce il valore', async () => {
    const { kv, storage } = setup();

    await storage.setItem(AUTH, SESSION);

    expect(await storage.getItem(AUTH)).toBe(SESSION);
    expect(kv.items.get(AUTH)).not.toContain(ACCESS_TOKEN);
    expect(await decryptRaw(kv.items.get(AUTH))).toBe(SESSION);
  });

  it('i caratteri non ASCII passano intatti (UTF-8)', async () => {
    const { kv, keyStore, storage } = setup();
    const value = JSON.stringify({ nome: 'Niccolò è già qui ✓' });

    await storage.setItem(AUTH, value);
    const next = createSecureSessionStorage({
      kv,
      keyStore,
      cipher: nodeCipher(),
    });

    expect(await next.getItem(AUTH)).toBe(value);
  });

  it('setItem aggiorna subito la cache: peek vede il valore prima della scrittura', async () => {
    const { storage } = setup();

    const written = storage.setItem(AUTH, SESSION);
    expect(storage.peek(AUTH)).toBe(SESSION);
    await written;
  });

  it('removeItem poi getItem dà null, e la voce sparisce dal kv', async () => {
    const { kv, storage } = setup({ kv: { [AUTH]: SESSION } });
    await storage.load([AUTH]);

    await storage.removeItem(AUTH);

    expect(storage.peek(AUTH)).toBeNull();
    expect(await storage.getItem(AUTH)).toBeNull();
    expect(kv.items.has(AUTH)).toBe(false);
  });

  it('ogni setItem cifra di nuovo: lo stesso valore salvato due volte dà testi diversi', async () => {
    const { kv, storage } = setup();

    await storage.setItem(AUTH, SESSION);
    const first = kv.items.get(AUTH);
    await storage.setItem(AUTH, SESSION);

    expect(kv.items.get(AUTH)).not.toBe(first);
  });

  it('le scritture arrivano al kv in ordine anche se la cifratura risponde in disordine', async () => {
    const kv = fakeKv();
    const base = nodeCipher();
    const delays = [30, 0, 10];
    let call = 0;
    const cipher: SessionCipher = {
      ...base,
      async encrypt(keyHex, plaintext) {
        const delay = delays[call++] ?? 0;
        await new Promise((resolve) => setTimeout(resolve, delay));
        return base.encrypt(keyHex, plaintext);
      },
    };
    const storage = createSecureSessionStorage({
      kv,
      keyStore: fakeKeyStore(),
      cipher,
    });

    await Promise.all([
      storage.setItem(AUTH, 'primo'),
      storage.setItem(AUTH, 'secondo'),
      storage.setItem(AUTH, 'terzo'),
    ]);

    expect(await decryptRaw(kv.items.get(AUTH))).toBe('terzo');
  });

  it('una rimozione dopo una scrittura lenta vince: il kv resta vuoto', async () => {
    const kv = fakeKv();
    const base = nodeCipher();
    const cipher: SessionCipher = {
      ...base,
      async encrypt(keyHex, plaintext) {
        await new Promise((resolve) => setTimeout(resolve, 20));
        return base.encrypt(keyHex, plaintext);
      },
    };
    const storage = createSecureSessionStorage({
      kv,
      keyStore: fakeKeyStore(),
      cipher,
    });

    await Promise.all([storage.setItem(AUTH, SESSION), storage.removeItem(AUTH)]);

    expect(kv.items.has(AUTH)).toBe(false);
    expect(storage.peek(AUTH)).toBeNull();
  });

  it('una scrittura mentre load sta migrando vince sul valore letto', async () => {
    const kv = fakeKv({ [AUTH]: SESSION });
    const base = nodeCipher();
    let migrating: () => void = () => undefined;
    const started = new Promise<void>((resolve) => {
      migrating = resolve;
    });
    const cipher: SessionCipher = {
      ...base,
      async encrypt(keyHex, plaintext) {
        migrating();
        await new Promise((resolve) => setTimeout(resolve, 10));
        return base.encrypt(keyHex, plaintext);
      },
    };
    const storage = createSecureSessionStorage({
      kv,
      keyStore: fakeKeyStore(),
      cipher,
    });

    const loading = storage.load([AUTH]);
    // La lettura è già in corso: la migrazione sta cifrando la sessione in chiaro.
    await started;
    const written = storage.setItem(AUTH, 'nuova');
    await Promise.all([loading, written]);

    expect(storage.peek(AUTH)).toBe('nuova');
    expect(await decryptRaw(kv.items.get(AUTH))).toBe('nuova');
  });

  it('un errore di scrittura fa fallire quella chiamata ma non le successive', async () => {
    const kv = fakeKv();
    const base = nodeCipher();
    let fail = true;
    const cipher: SessionCipher = {
      ...base,
      async encrypt(keyHex, plaintext) {
        if (fail) {
          fail = false;
          throw new Error('cifratura non riuscita');
        }
        return base.encrypt(keyHex, plaintext);
      },
    };
    const storage = createSecureSessionStorage({
      kv,
      keyStore: fakeKeyStore(),
      cipher,
    });

    await expect(storage.setItem(AUTH, 'primo')).rejects.toThrow('cifratura non riuscita');
    await storage.setItem(AUTH, 'secondo');

    expect(await decryptRaw(kv.items.get(AUTH))).toBe('secondo');
  });
});

describe('createSecureSessionStorage: chiave nel SecureStore', () => {
  it('al primo avvio load e getItem insieme creano una sola chiave', async () => {
    const kv = fakeKv({ [AUTH]: SESSION });
    const keyStore = fakeKeyStore();
    const keys = [KEY, OTHER_KEY];
    const base = nodeCipher();
    let generated = 0;
    const cipher: SessionCipher = {
      ...base,
      // Ogni chiamata darebbe una chiave diversa: due generazioni romperebbero la sessione.
      generateKeyHex: async () => keys[generated++] ?? KEY,
    };
    const storage = createSecureSessionStorage({ kv, keyStore, cipher });

    const [, value] = await Promise.all([storage.load([AUTH]), storage.getItem(AUTH)]);

    expect(generated).toBe(1);
    expect(value).toBe(SESSION);
    expect(keyStore.items.get(SESSION_KEY_ITEM)).toBe(KEY);
    const next = createSecureSessionStorage({ kv, keyStore, cipher: nodeCipher() });
    expect(await next.getItem(AUTH)).toBe(SESSION);
  });

  it('due letture insieme della stessa voce la decifrano una volta sola', async () => {
    const { kv, keyStore } = setup();
    const writer = createSecureSessionStorage({ kv, keyStore, cipher: nodeCipher() });
    await writer.setItem(AUTH, SESSION);
    const base = nodeCipher();
    const decrypt = vi.fn(base.decrypt);
    const storage = createSecureSessionStorage({ kv, keyStore, cipher: { ...base, decrypt } });

    const values = await Promise.all([
      storage.load([AUTH]),
      storage.getItem(AUTH),
      storage.getItem(AUTH),
    ]);

    expect(values.slice(1)).toEqual([SESSION, SESSION]);
    expect(decrypt).toHaveBeenCalledTimes(1);
  });

  it('crea la chiave una volta sola e la riusa tra le istanze', async () => {
    const kv = fakeKv();
    const keyStore = fakeKeyStore();
    const cipher = nodeCipher();
    const first = createSecureSessionStorage({ kv, keyStore, cipher });
    await first.setItem(AUTH, SESSION);
    await first.setItem('altra-voce', 'valore');

    const second = createSecureSessionStorage({ kv, keyStore, cipher });
    await second.load([AUTH]);

    expect(cipher.generated).toBe(1);
    expect(keyStore.items.get(SESSION_KEY_ITEM)).toBe(KEY);
    expect(second.peek(AUTH)).toBe(SESSION);
  });

  it('usa la chiave già salvata senza generarne una nuova', async () => {
    const { cipher, kv, storage } = setup({
      keyStore: { [SESSION_KEY_ITEM]: OTHER_KEY },
    });

    await storage.setItem(AUTH, SESSION);

    expect(cipher.generated).toBe(0);
    expect(await decryptRaw(kv.items.get(AUTH), OTHER_KEY)).toBe(SESSION);
  });

  it('un errore di lettura del SecureStore arriva da load e da getItem, e non tocca il kv', async () => {
    const kv = fakeKv({ [AUTH]: SESSION });
    const keyStore: KeyStore = {
      getItemAsync: () => Promise.reject(new Error('keystore locked')),
      setItemAsync: vi.fn(() => Promise.resolve()),
    };
    const cipher = nodeCipher();
    const storage = createSecureSessionStorage({ kv, keyStore, cipher });

    await expect(storage.load([AUTH])).rejects.toThrow('keystore locked');
    await expect(storage.getItem(AUTH)).rejects.toThrow('keystore locked');
    await expect(storage.setItem(AUTH, 'nuova')).rejects.toThrow('keystore locked');

    expect(cipher.generated).toBe(0);
    expect(keyStore.setItemAsync).not.toHaveBeenCalled();
    expect(kv.items.get(AUTH)).toBe(SESSION);
  });

  it('dopo un errore di lettura si può riprovare: il secondo load riesce', async () => {
    const kv = fakeKv({ [AUTH]: SESSION });
    const store = fakeKeyStore();
    let fail = true;
    const keyStore: KeyStore = {
      getItemAsync: (key) => {
        if (fail) {
          fail = false;
          return Promise.reject(new Error('keystore locked'));
        }
        return store.getItemAsync(key);
      },
      setItemAsync: (key, value) => store.setItemAsync(key, value),
    };
    const storage = createSecureSessionStorage({
      kv,
      keyStore,
      cipher: nodeCipher(),
    });

    await expect(storage.load([AUTH])).rejects.toThrow('keystore locked');
    await storage.load([AUTH]);

    expect(storage.peek(AUTH)).toBe(SESSION);
    expect(kv.items.get(AUTH)).toMatch(/^enc1:/);
  });

  it('una chiave che non supera la rilettura fa fallire load e non cifra niente', async () => {
    const kv = fakeKv({ [AUTH]: SESSION });
    // Un SecureStore che accetta la scrittura ma non conserva niente.
    const keyStore: KeyStore = {
      getItemAsync: async () => null,
      setItemAsync: async () => undefined,
    };
    const storage = createSecureSessionStorage({
      kv,
      keyStore,
      cipher: nodeCipher(),
    });

    await expect(storage.load([AUTH])).rejects.toThrow(/rilettura/);
    await expect(storage.setItem('altra-voce', 'valore')).rejects.toThrow(/rilettura/);

    expect(kv.items.get(AUTH)).toBe(SESSION);
    expect([...kv.items.values()].some((value) => value.startsWith('enc1:'))).toBe(false);
  });

  it('una chiave salvata rovinata è un errore, mai sostituita in silenzio', async () => {
    const { cipher, keyStore, storage } = setup({
      kv: { [AUTH]: SESSION },
      keyStore: { [SESSION_KEY_ITEM]: 'abc' },
    });

    await expect(storage.load([AUTH])).rejects.toThrow(/chiave della sessione/);

    expect(cipher.generated).toBe(0);
    expect(keyStore.items.get(SESSION_KEY_ITEM)).toBe('abc');
  });

  it('una chiave generata non valida non viene salvata', async () => {
    const keyStore = fakeKeyStore();
    const storage = createSecureSessionStorage({
      kv: fakeKv(),
      keyStore,
      cipher: nodeCipher('non-esadecimale'),
    });

    await expect(storage.setItem(AUTH, SESSION)).rejects.toThrow(/chiave della sessione/);
    expect(keyStore.items.size).toBe(0);
  });
});

describe('createSecureSessionStorage: dati illeggibili', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('un testo cifrato rovinato vale null e viene tolto: al massimo si rientra', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const { kv, storage } = setup({ kv: { [AUTH]: 'enc1:rovinato' } });

    await storage.load([AUTH]);

    expect(storage.peek(AUTH)).toBeNull();
    expect(kv.items.has(AUTH)).toBe(false);
    expect(warn).toHaveBeenCalledTimes(1);
    const message = String(warn.mock.calls[0]?.[0]);
    expect(message).toContain(AUTH);
    expect(message).not.toContain('rovinato');
    expect(message).not.toContain(KEY);
  });

  it("un valore cifrato con un'altra chiave vale null e viene tolto", async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const other = setup({ keyStore: { [SESSION_KEY_ITEM]: OTHER_KEY } });
    await other.storage.setItem(AUTH, SESSION);
    const raw = other.kv.items.get(AUTH) ?? '';

    const { kv, storage } = setup({
      kv: { [AUTH]: raw },
      keyStore: { [SESSION_KEY_ITEM]: KEY },
    });

    expect(await storage.getItem(AUTH)).toBeNull();
    expect(kv.items.has(AUTH)).toBe(false);
  });
});
