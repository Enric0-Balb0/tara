import { beforeEach, describe, expect, it } from 'vitest';

import { CURRENT_POLICY_VERSION, needsConsent } from '@/domain/consent';

import { grantConsent, lastConsent, latestConsent, revokeConsent } from './consentStore';
import { initDatabase } from '../database/schema';
import type { SqlDatabase } from '../database/sql';
import { openTestDatabase } from '../testing/nodeDatabase';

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
  it("senza una versione dell'app (non disponibile) salva NULL, non una stringa vuota", async () => {
    await grantConsent(db, USER, NOW, null);
    expect(latestConsent(db, USER)?.app_version).toBeNull();
  });

  it("un consenso nuovo riporta la versione dell'app di quel momento, il vecchio no", async () => {
    await grantConsent(db, USER, NOW, '1.0.0');
    await grantConsent(db, USER, later(60), '1.1.0');
    const rows = await db.getAllAsync<{ app_version: string }>(
      'SELECT app_version FROM consent_record ORDER BY rowid',
    );
    expect(rows.map((r) => r.app_version)).toEqual(['1.0.0', '1.1.0']);
  });

  it('senza consenso la lettura dà null', () => {
    expect(latestConsent(db, USER)).toBeNull();
  });

  it('il consenso dato salva versione, età, momento e updated_at', async () => {
    await grantConsent(db, USER, NOW, '1.4.2');
    const row = latestConsent(db, USER);
    expect(row).toMatchObject({
      app_version: '1.4.2',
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
    await grantConsent(db, USER, NOW, null);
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
    await grantConsent(db, USER, NOW, null);
    await revokeConsent(db, USER, later(5));
    await grantConsent(db, USER, later(10), null);
    const row = latestConsent(db, USER);
    expect(row?.granted_at).toBe(later(10).toISOString());
    expect(row?.revoked_at).toBeNull();
    const rows = await db.getAllAsync('SELECT id FROM consent_record WHERE user_id = ?', USER);
    expect(rows).toHaveLength(2);
  });

  it("conta l'ordine di inserimento, non l'orologio: un consenso nuovo con l'ora indietro vale", async () => {
    await grantConsent(db, USER, NOW, null);
    await revokeConsent(db, USER, later(60));
    // L'orologio del telefono torna indietro di un giorno prima del nuovo consenso.
    await grantConsent(db, USER, later(-24 * 60), null);
    const row = latestConsent(db, USER);
    expect(row?.granted_at).toBe(later(-24 * 60).toISOString());
    expect(row?.revoked_at).toBeNull();
    expect(needsConsent(row, CURRENT_POLICY_VERSION)).toBe(false);
  });

  describe('righe arrivate dal server dopo il consenso dato qui', () => {
    const arrived = (id: string, version: string, revokedAt: string | null) =>
      db.runAsync(
        `INSERT INTO consent_record (id, user_id, purpose, policy_version, age_confirmed,
           granted_at, revoked_at, created_at, updated_at)
         VALUES (?, ?, 'health_data', ?, 1, ?, ?, ?, ?)`,
        id,
        USER,
        version,
        later(-60).toISOString(),
        revokedAt,
        later(-60).toISOString(),
        revokedAt ?? later(-60).toISOString(),
      );
    const valid = () => !needsConsent(latestConsent(db, USER), CURRENT_POLICY_VERSION);

    it("un consenso per un'informativa vecchia non prende il posto di quello valido", async () => {
      await grantConsent(db, USER, NOW, null);
      await arrived('c-old', '2026-11-28', null);
      expect(latestConsent(db, USER)?.granted_at).toBe(NOW.toISOString());
      expect(valid()).toBe(true);
    });

    it('nemmeno uno già revocato, ma la revoca di quello valido sì', async () => {
      await grantConsent(db, USER, NOW, null);
      await arrived('c-revoked', CURRENT_POLICY_VERSION, later(-30).toISOString());
      expect(valid()).toBe(true);
      // La revoca fatta su un altro telefono arriva sulla riga stessa.
      await db.runAsync(
        "UPDATE consent_record SET revoked_at = ? WHERE id <> 'c-revoked'",
        later(5).toISOString(),
      );
      expect(valid()).toBe(false);
    });

    it('una revoca vale anche per il consenso che chi revocava non aveva ancora ricevuto', async () => {
      await grantConsent(db, USER, NOW, null);
      await arrived('c-other', CURRENT_POLICY_VERSION, later(5).toISOString());
      expect(valid()).toBe(false);
      await grantConsent(db, USER, later(10), null);
      expect(valid()).toBe(true);
    });

    it('un consenso nuovo viene dopo la revoca nota, anche con un orologio indietro', async () => {
      await grantConsent(db, USER, NOW, null);
      await arrived('c-other', CURRENT_POLICY_VERSION, later(24 * 60).toISOString());
      expect(valid()).toBe(false);
      await grantConsent(db, USER, later(1), null);
      expect(valid()).toBe(true);
      // La prova resta l'ora letta sul telefono.
      expect(latestConsent(db, USER)?.granted_at).toBe(later(1).toISOString());
      // Una revoca di un altro utente non c'entra.
      await grantConsent(db, OTHER, later(2), null);
      expect(latestConsent(db, OTHER)?.created_at).toBe(later(2).toISOString());
    });

    it('una revoca fatta qui li ferma tutti', async () => {
      await grantConsent(db, USER, NOW, null);
      await arrived('c-other', CURRENT_POLICY_VERSION, null);
      await arrived('c-old', '2026-11-28', null);
      await revokeConsent(db, USER, later(5));
      expect(valid()).toBe(false);
      expect(latestConsent(db, USER)?.revoked_at).toBe(later(5).toISOString());
    });
  });

  describe('lastConsent: che cosa si è accettato o revocato per ultimo', () => {
    const add = (id: string, version: string, given: number, revoked: number | null = null) =>
      db.runAsync(
        `INSERT INTO consent_record (id, user_id, purpose, policy_version, age_confirmed,
           granted_at, revoked_at, created_at, updated_at)
         VALUES (?, ?, 'health_data', ?, 1, ?, ?, ?, ?)`,
        id,
        USER,
        version,
        later(given).toISOString(),
        revoked === null ? null : later(revoked).toISOString(),
        later(given).toISOString(),
        later(revoked ?? given).toISOString(),
      );

    it('le righe vecchie arrivate dopo dal server non coprono il consenso ancora valido', async () => {
      await add('dato-qui', '2026-12-25', 0);
      await add('revocato', '2026-12-20', -90, -60);
      await add('vecchio', '2026-12-22', -30);
      expect(lastConsent(db, USER)?.id).toBe('dato-qui');
    });

    it('dopo una revoca dà la più recente, in qualunque ordine arrivino', async () => {
      await add('seconda', '2026-12-25', -30, -10);
      await add('prima', '2026-12-22', -90, -60);
      // Attivo ma dato prima della revoca: la revoca vale anche per lui.
      await add('superato', '2026-12-22', -20);
      expect(lastConsent(db, USER)?.id).toBe('seconda');
    });

    it('non guarda gli altri utenti né le righe eliminate', async () => {
      await grantConsent(db, OTHER, NOW, null);
      await add('eliminato', '2026-12-25', 0);
      await db.runAsync("UPDATE consent_record SET deleted_at = 'x' WHERE id = 'eliminato'");
      expect(lastConsent(db, USER)).toBeNull();
    });
  });

  it('per una versione diversa vale il consenso dato a quella', async () => {
    await grantConsent(db, USER, NOW, null);
    expect(needsConsent(latestConsent(db, USER, 'nuova'), 'nuova')).toBe(true);
    await db.runAsync("UPDATE consent_record SET policy_version = 'nuova'");
    await grantConsent(db, USER, later(1), null);
    expect(latestConsent(db, USER, 'nuova')?.granted_at).toBe(NOW.toISOString());
  });

  it("l'utente B non vede né revoca il consenso di A", async () => {
    await grantConsent(db, USER, NOW, null);
    expect(latestConsent(db, OTHER)).toBeNull();
    expect(await revokeConsent(db, OTHER, later(1))).toBe(false);
    expect(latestConsent(db, USER)?.revoked_at).toBeNull();
  });

  it('una riga eliminata in modo logico non conta', async () => {
    await grantConsent(db, USER, NOW, null);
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
