/**
 * Le porte vere della migrazione a SQLCipher (`dbEncryption.ts`): file di expo-file-system
 * nella cartella dei database di expo-sqlite, connessioni nuove di expo-sqlite, SecureStore
 * dell'app e byte casuali di expo-crypto. Anche la cartella dei database per cancellare quelli
 * messi da parte (`clearAsideDatabases`).
 * Colla di piattaforma, fuori dai test di Vitest: la logica è in `dbEncryption.ts`.
 */
import { getRandomBytesAsync } from 'expo-crypto';
import { Directory, File, FileMode } from 'expo-file-system';
import { defaultDatabaseDirectory, openDatabaseAsync } from 'expo-sqlite';

import type { AsideDatabasesPorts, DbEncryptionPorts } from './dbEncryption';
import { keyPragma } from './dbKey';
import { secureKeyStore } from './secureStore';

const HEADER_BYTES = 16;
/** Percorso semplice (non un URI), come lo vuole expo-sqlite e come lo usa `ATTACH`. */
const directory = String(defaultDatabaseDirectory);

function file(name: string): File {
  return new File(`file://${directory}/${name}`);
}

export const dbEncryptionPorts: DbEncryptionPorts = {
  files: {
    exists: async (name) => file(name).exists,
    size: async (name) => file(name).size,
    async readHeader(name) {
      // Solo le prime 16 byte, senza leggere tutto il database.
      const handle = file(name).open(FileMode.ReadOnly);
      try {
        return handle.readBytesSync(HEADER_BYTES);
      } finally {
        handle.close();
      }
    },
    // Senza overwrite: fallisce se la destinazione esiste. Stessa cartella, quindi una rinomina.
    move: (from, to) => file(from).move(file(to)),
    async remove(name) {
      const target = file(name);
      if (target.exists) target.delete();
    },
    path: (name) => `${directory}/${name}`,
  },
  sqlite: {
    async open(name, key) {
      const db = await openDatabaseAsync(name, { useNewConnection: true });
      if (key === null) return db;
      try {
        await db.execAsync(keyPragma(key));
      } catch (error) {
        await db.closeAsync().catch(() => undefined);
        throw error;
      }
      return db;
    },
  },
  keys: { store: secureKeyStore, randomBytes: getRandomBytesAsync },
  now: () => Date.now(),
  warn: (message) => console.warn(message),
};

/** La cartella dei database, per cancellare quelli messi da parte all'uscita con la pulizia. */
export const asideDatabasesPorts: AsideDatabasesPorts = {
  list: async () => {
    const folder = new Directory(`file://${directory}`);
    return folder.exists ? folder.list().map((entry) => entry.name) : [];
  },
  remove: (name) => dbEncryptionPorts.files.remove(name),
};
