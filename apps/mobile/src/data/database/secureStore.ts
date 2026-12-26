/**
 * SecureStore dell'app per le chiavi (RNF-15). Leggibile solo dopo il primo sblocco del
 * telefono e solo su questo dispositivo: niente copia nei backup iCloud o in un altro
 * telefono, dove il database cifrato non c'è comunque.
 * Colla di piattaforma, fuori dai test di Vitest: la logica è in `dbKey.ts`.
 */
import * as SecureStore from 'expo-secure-store';

import type { KeyStore } from './dbKey';

const OPTIONS: SecureStore.SecureStoreOptions = {
  keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY,
};

export const secureKeyStore: KeyStore = {
  getItemAsync: (key) => SecureStore.getItemAsync(key, OPTIONS),
  setItemAsync: (key, value) => SecureStore.setItemAsync(key, value, OPTIONS),
};
