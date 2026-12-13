/**
 * Il cifrario della sessione con l'AES-256-GCM nativo di expo-crypto (iv casuale di 12 byte
 * a ogni cifratura, tag di 16). Il testo in chiaro passa come byte: una stringa sarebbe
 * presa per base64.
 * Colla di piattaforma, fuori dai test di Vitest: la logica è in `secureSessionStorage.ts`.
 */
import {
  AESEncryptionKey,
  AESKeySize,
  AESSealedData,
  aesDecryptAsync,
  aesEncryptAsync,
} from 'expo-crypto';

import type { SessionCipher } from './secureSessionStorage';

export const sessionCipher: SessionCipher = {
  async generateKeyHex() {
    const key = await AESEncryptionKey.generate(AESKeySize.AES256);
    return key.encoded('hex');
  },
  async encrypt(keyHex, plaintext) {
    const key = await AESEncryptionKey.import(keyHex, 'hex');
    const sealed = await aesEncryptAsync(plaintext, key);
    return sealed.combined('base64');
  },
  async decrypt(keyHex, combinedBase64) {
    const key = await AESEncryptionKey.import(keyHex, 'hex');
    return aesDecryptAsync(AESSealedData.fromCombined(combinedBase64), key, {
      output: 'bytes',
    });
  },
};
