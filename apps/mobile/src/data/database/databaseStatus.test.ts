import { describe, expect, it } from 'vitest';

import {
  bootNotice,
  ENCRYPTED_LABEL,
  encryptionStatusLabel,
  PLAINTEXT_LABEL,
} from './databaseStatus';
import type { PrepareOutcome } from './dbEncryption';

const KEYED: PrepareOutcome[] = ['fresh', 'encrypted', 'migrated', 'key-lost'];

describe('encryptionStatusLabel', () => {
  it.each(KEYED)('con la chiave in uso (%s): cifrati', (outcome) => {
    expect(encryptionStatusLabel(outcome)).toBe(ENCRYPTED_LABEL);
  });

  it('nel ripiego in chiaro dice che si riprova al prossimo avvio', () => {
    expect(encryptionStatusLabel('plaintext-fallback')).toBe(PLAINTEXT_LABEL);
    expect(PLAINTEXT_LABEL).toBe(
      'Dati sul dispositivo: non ancora cifrati (nuovo tentativo al prossimo avvio)',
    );
  });
});

describe('bootNotice', () => {
  it('con la chiave persa avvisa che il vecchio file resta da parte e si riparte da vuoto', () => {
    const notice = bootNotice('key-lost');
    expect(notice?.message).toMatch(/viene conservato/);
    expect(notice?.message).toMatch(/senza dati/);
  });

  it.each<PrepareOutcome>(['fresh', 'encrypted', 'migrated', 'plaintext-fallback'])(
    'negli altri esiti (%s) nessun avviso',
    (outcome) => {
      expect(bootNotice(outcome)).toBeNull();
    },
  );
});
