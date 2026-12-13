import { describe, expect, it } from 'vitest';

import {
  createDbKey,
  DB_KEY_ITEM,
  keyLiteral,
  keyPragma,
  type KeyStore,
  readDbKey,
} from './dbKey';

// Chiave finta a bassa entropia: valida per la forma, e gitleaks non la scambia per un segreto.
const KEY = 'ab12'.repeat(16);

/** Un SecureStore in memoria, con le voci in vista per le verifiche. */
function fakeStore(initial: Record<string, string> = {}) {
  const items = new Map(Object.entries(initial));
  const store: KeyStore & { items: Map<string, string> } = {
    items,
    async getItemAsync(key) {
      return items.get(key) ?? null;
    },
    async setItemAsync(key, value) {
      items.set(key, value);
    },
  };
  return store;
}

function bytes(...values: number[]): (n: number) => Promise<Uint8Array> {
  return async (n) => Uint8Array.from({ length: n }, (_, i) => values[i % values.length] ?? 0);
}

describe('readDbKey', () => {
  it('senza chiave salvata restituisce null', async () => {
    expect(await readDbKey(fakeStore())).toBeNull();
  });

  it('restituisce la chiave salvata', async () => {
    expect(await readDbKey(fakeStore({ [DB_KEY_ITEM]: KEY }))).toBe(KEY);
  });

  it('una chiave rovinata è un errore: mai sostituita in silenzio', async () => {
    for (const corrupt of ['', 'abc', KEY.toUpperCase(), `${KEY}00`, `${KEY.slice(0, 63)}g`]) {
      await expect(readDbKey(fakeStore({ [DB_KEY_ITEM]: corrupt }))).rejects.toThrow(
        /chiave del database/,
      );
    }
  });

  it("un errore del SecureStore arriva al chiamante: non vuol dire 'nessuna chiave'", async () => {
    const store: KeyStore = {
      getItemAsync: () => Promise.reject(new Error('keystore locked')),
      setItemAsync: () => Promise.resolve(),
    };
    await expect(readDbKey(store)).rejects.toThrow('keystore locked');
  });
});

describe('createDbKey', () => {
  it('genera 32 byte, li salva in esadecimale minuscolo e verifica la rilettura', async () => {
    const store = fakeStore();
    const requested: number[] = [];
    const key = await createDbKey(store, async (n) => {
      requested.push(n);
      return bytes(0x00, 0x0f, 0xa5, 0xff)(n);
    });
    expect(requested).toEqual([32]);
    expect(key).toBe('000fa5ff'.repeat(8));
    expect(store.items.get(DB_KEY_ITEM)).toBe(key);
  });

  it('se la rilettura non coincide fallisce e non restituisce la chiave', async () => {
    const store: KeyStore = {
      getItemAsync: async () => null,
      setItemAsync: async () => {},
    };
    await expect(createDbKey(store, bytes(1))).rejects.toThrow(/rilettura/);
  });

  it('un errore di scrittura arriva al chiamante', async () => {
    const store: KeyStore = {
      getItemAsync: async () => null,
      setItemAsync: () => Promise.reject(new Error('disk full')),
    };
    await expect(createDbKey(store, bytes(1))).rejects.toThrow('disk full');
  });

  it('rifiuta byte casuali della lunghezza sbagliata, senza salvare nulla', async () => {
    const store = fakeStore();
    await expect(createDbKey(store, async () => new Uint8Array(16))).rejects.toThrow(
      /chiave del database/,
    );
    expect(store.items.size).toBe(0);
  });
});

describe('keyPragma e keyLiteral', () => {
  it('scrivono la chiave grezza in esadecimale, senza derivazione', () => {
    expect(keyPragma(KEY)).toBe(`PRAGMA key = "x'${KEY}'"`);
    expect(keyLiteral(KEY)).toBe(`"x'${KEY}'"`);
  });

  it("rifiutano tutto ciò che non è una chiave valida: niente SQL iniettato", () => {
    const bad = [
      KEY.toUpperCase(),
      KEY.slice(0, 62),
      `${KEY}ab`,
      `${KEY.slice(0, 62)}'"`,
      `${KEY.slice(0, 60)}'; DROP TABLE food; --`,
      '',
    ];
    for (const value of bad) {
      expect(() => keyPragma(value)).toThrow(/chiave del database/);
      expect(() => keyLiteral(value)).toThrow(/chiave del database/);
    }
  });
});
