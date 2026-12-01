import { beforeEach, describe, expect, it } from 'vitest';

import { CURRENT_POLICY_VERSION, needsConsent } from '@/domain/consent';

import { grantConsent, latestConsent, revokeConsent } from './consentStore';
import { initDatabase } from './schema';
import type { SqlDatabase } from './sql';
import { openTestDatabase } from './testing/nodeDatabase';

const USER = '0195f1a2-0000-7000-8000-000000000001';
const OTHER = '0195f1a2-0000-7000-8000-000000000002';
const NOW = new Date('2026-11-28T09:30:00.000Z');
const later = (minutes: number) => new Date(NOW.getTime() + minutes * 60_000);

let db: SqlDatabase;

beforeEach(async () => {
  db = openTestDatabase();
  await initDatabase(db);
});

describe('consenso ai dati di salute', () => {
  it('senza consenso la lettura dà null', () => {
    expect(latestConsent(db, USER)).toBeNull();
  });

  it('il consenso dato salva versione, età, momento e updated_at', async () => {
    await grantConsent(db, USER, NOW);
    const row = latestConsent(db, USER);
    expect(row).toMatchObject({
      user_id: USER,
      purpose: 'health_data',
      policy_version: CURRENT_POLICY_VERSION,
      age_confirmed: 1,
      granted_at: NOW.toISOString(),
      revoked_at: null,
      created_at: NOW.toISOString(),
      updated_at: NOW.toISOString(),
      deleted_at: null,
    });
    expect(needsConsent(row, CURRENT_POLICY_VERSION)).toBe(false);
  });

  it('la revoca segna revoked_at e updated_at, senza cancellare la riga', async () => {
    await grantConsent(db, USER, NOW);
    expect(await revokeConsent(db, USER, later(5))).toBe(true);
    const row = latestConsent(db, USER);
    expect(row?.revoked_at).toBe(later(5).toISOString());
    expect(row?.updated_at).toBe(later(5).toISOString());
    expect(row?.granted_at).toBe(NOW.toISOString());
    expect(needsConsent(row, CURRENT_POLICY_VERSION)).toBe(true);
    // Niente da revocare una seconda volta.
    expect(await revokeConsent(db, USER, later(6))).toBe(false);
  });

  it('un nuovo consenso dopo la revoca è una riga nuova: la storia resta', async () => {
    await grantConsent(db, USER, NOW);
    await revokeConsent(db, USER, later(5));
    await grantConsent(db, USER, later(10));
    const row = latestConsent(db, USER);
    expect(row?.granted_at).toBe(later(10).toISOString());
    expect(row?.revoked_at).toBeNull();
    const rows = await db.getAllAsync('SELECT id FROM consent_record WHERE user_id = ?', USER);
    expect(rows).toHaveLength(2);
  });

  it("conta l'ordine di inserimento, non l'orologio: un consenso nuovo con l'ora indietro vale", async () => {
    await grantConsent(db, USER, NOW);
    await revokeConsent(db, USER, later(60));
    // L'orologio del telefono torna indietro di un giorno prima del nuovo consenso.
    await grantConsent(db, USER, later(-24 * 60));
    const row = latestConsent(db, USER);
    expect(row?.granted_at).toBe(later(-24 * 60).toISOString());
    expect(row?.revoked_at).toBeNull();
    expect(needsConsent(row, CURRENT_POLICY_VERSION)).toBe(false);
  });

  it("l'utente B non vede né revoca il consenso di A", async () => {
    await grantConsent(db, USER, NOW);
    expect(latestConsent(db, OTHER)).toBeNull();
    expect(await revokeConsent(db, OTHER, later(1))).toBe(false);
    expect(latestConsent(db, USER)?.revoked_at).toBeNull();
  });

  it('una riga eliminata in modo logico non conta', async () => {
    await grantConsent(db, USER, NOW);
    await db.runAsync('UPDATE consent_record SET deleted_at = ?', later(1).toISOString());
    expect(latestConsent(db, USER)).toBeNull();
  });

  it('il vincolo consent_health_needs_age rifiuta il consenso senza i 18 anni', async () => {
    await expect(
      db.runAsync(
        `INSERT INTO consent_record (id, user_id, purpose, policy_version, age_confirmed,
           granted_at, created_at, updated_at)
         VALUES ('c1', ?, 'health_data', ?, 0, ?, ?, ?)`,
        USER,
        CURRENT_POLICY_VERSION,
        NOW.toISOString(),
        NOW.toISOString(),
        NOW.toISOString(),
      ),
    ).rejects.toThrow(/consent_health_needs_age/);
  });

  it('i vincoli rifiutano una finalità sconosciuta e un valore di età non booleano', async () => {
    const insert = (id: string, purpose: string, age: number) =>
      db.runAsync(
        `INSERT INTO consent_record (id, user_id, purpose, policy_version, age_confirmed,
           granted_at, created_at, updated_at)
         VALUES (?, ?, ?, '2026-11-28', ?, 'x', 'x', 'x')`,
        id,
        USER,
        purpose,
        age,
      );
    await expect(insert('c2', 'marketing', 1)).rejects.toThrow(/consent_purpose_valid/);
    await expect(insert('c3', 'health_data', 2)).rejects.toThrow(/consent_age_confirmed_valid/);
  });
});
