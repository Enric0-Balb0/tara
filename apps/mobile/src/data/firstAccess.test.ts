import { beforeEach, describe, expect, it } from 'vitest';

import { grantConsent } from './account/consentStore';
import { firstAccessNeeded, syncFirstAccess } from './firstAccess';
import { wipePersonalData } from './account/privacyStore';
import { savedProfile, skipSetup } from './profileStore';
import { initDatabase } from './database/schema';
import type { SqlDatabase } from './database/sql';
import { runSync } from './sync/syncEngine';
import { restoreThenDefaults } from './sync/syncRestore';
import { deleteDayType, ensureDayTypes, setTarget } from './targetsStore';
import { trainingAndRest } from './testing/dayTypes';
import { type FakeServer, fakeServer } from './testing/fakeSyncServer';
import { openTestDatabase } from './testing/nodeDatabase';
import { markRestored } from './testing/restored';
import { setWaterTarget } from './waterStore';

const USER = '0195f1a2-0000-7000-8000-000000000001';
const OTHER = '0195f1a2-0000-7000-8000-000000000002';
const NOW = new Date('2026-12-20T10:00:00.000Z');
const NONE = { kcal: null, protein_g: null, carbs_g: null, fat_g: null };

let db: SqlDatabase;

beforeEach(async () => {
  db = openTestDatabase();
  await initDatabase(db);
});

const putProfile = (value: string) =>
  db.runAsync(
    "INSERT INTO user_setting (user_id, key, value, updated_at) VALUES (?, 'profile', ?, 'x')",
    USER,
    value,
  );

describe('firstAccessNeeded (RF-160)', () => {
  it('non prima che il ripristino riesca', async () => {
    expect(firstAccessNeeded(db, USER)).toBe(false);
    await markRestored(db, USER);
    expect(firstAccessNeeded(db, USER)).toBe(true);
    expect(firstAccessNeeded(db, OTHER)).toBe(false);
  });

  it('senza rete al primo avvio no, anche se i predefiniti ci sono già', async () => {
    const offline = async () => ({ kind: 'failed', reason: 'offline' }) as const;
    expect(await restoreThenDefaults(db, USER, offline)).toBe('offline');
    expect(await ensureDayTypes(db, USER, NOW)).toHaveLength(1);
    expect(firstAccessNeeded(db, USER)).toBe(false);
  });

  it('con i tipi di giornata ma nessun target sì', async () => {
    await markRestored(db, USER);
    const [type] = await ensureDayTypes(db, USER, NOW);
    await setWaterTarget(db, USER, type!.id, 3000, NOW);
    await setTarget(db, USER, type!.id, '2026-12-20', NONE, NOW);
    expect(firstAccessNeeded(db, USER)).toBe(true);
  });

  it('mai a chi ha già un target, anche di un solo macro o di un tipo solo', async () => {
    await markRestored(db, USER, OTHER);
    const [, rest] = await trainingAndRest(db, USER, NOW);
    await setTarget(db, USER, rest!.id, '2026-12-20', { ...NONE, protein_g: 160 }, NOW);
    expect(firstAccessNeeded(db, USER)).toBe(false);
    expect(firstAccessNeeded(db, OTHER)).toBe(true);
  });

  it('il target di un tipo eliminato non conta', async () => {
    await markRestored(db, USER);
    const [, rest] = await trainingAndRest(db, USER, NOW);
    await setTarget(db, USER, rest!.id, '2026-12-20', { ...NONE, kcal: 2000 }, NOW);
    await deleteDayType(db, USER, rest!.id, NOW);
    expect(firstAccessNeeded(db, USER)).toBe(true);
  });

  it('mai due volte: chi ha saltato non lo rivede', async () => {
    await markRestored(db, USER);
    await skipSetup(db, USER, NOW);
    expect(firstAccessNeeded(db, USER)).toBe(false);
  });

  it('un profilo illeggibile vale come assente, finché non si salta', async () => {
    await markRestored(db, USER);
    await putProfile('boh');
    expect(firstAccessNeeded(db, USER)).toBe(true);
    await skipSetup(db, USER, NOW);
    expect(firstAccessNeeded(db, USER)).toBe(false);
  });
});

describe('con il ripristino vero', () => {
  const restore = async (server: FakeServer) => {
    await grantConsent(db, USER, NOW, null);
    const context = {
      userId: USER,
      getToken: async () => 'tok',
      apiUrl: 'http://api.test',
      now: () => NOW,
      fetch: server.fetch,
    };
    return restoreThenDefaults(db, USER, () => runSync(db, context));
  };
  const profileRow = (updated_at: string) => ({
    user_id: USER,
    key: 'profile',
    value: JSON.stringify({ goal: 'bulk', done_at: updated_at }),
    updated_at,
  });

  it('un account vuoto lo vede', async () => {
    expect(await restore(fakeServer())).toBe('restored');
    expect(firstAccessNeeded(db, USER)).toBe(true);
  });

  it('chi l’ha già compilato su un altro telefono no', async () => {
    const server = fakeServer();
    server.put('user_setting', profileRow('2026-12-19T10:00:00.000Z'));
    expect(await restore(server)).toBe('restored');
    expect(firstAccessNeeded(db, USER)).toBe(false);
    expect((await savedProfile(db, USER))?.goal).toBe('bulk');
  });

  it('partito senza rete, lo vede dopo il primo ripristino riuscito, se non ha target', async () => {
    const offline = async () => ({ kind: 'failed', reason: 'offline' }) as const;
    await restoreThenDefaults(db, USER, offline);
    await ensureDayTypes(db, USER, NOW);
    expect(await restore(fakeServer())).toBe('restored');
    expect(firstAccessNeeded(db, USER)).toBe(true);
  });

  it('partito senza rete con i target già sul server, non lo vede mai', async () => {
    const offline = async () => ({ kind: 'failed', reason: 'offline' }) as const;
    await restoreThenDefaults(db, USER, offline);
    await ensureDayTypes(db, USER, NOW);
    expect(firstAccessNeeded(db, USER)).toBe(false);
    const server = fakeServer();
    const stamp = '2026-12-19T10:00:00.000Z';
    server.put('day_type', {
      id: 'srv-type',
      user_id: USER,
      name: 'Ogni giorno',
      position: 0,
      updated_at: stamp,
      deleted_at: null,
    });
    server.put('day_type_target', {
      id: 'srv-target',
      user_id: USER,
      day_type_id: 'srv-type',
      valid_from: '2026-12-19',
      ...NONE,
      kcal: 2200,
      updated_at: stamp,
      deleted_at: null,
    });
    expect(await restore(server)).toBe('restored');
    expect(firstAccessNeeded(db, USER)).toBe(false);
  });
});

describe('syncFirstAccess', () => {
  const read = (userId: string) => firstAccessNeeded(db, userId);
  const none = { userId: null, needed: false, landing: null } as const;

  it('con lo stesso utente tiene lo stato, senza rileggere', () => {
    const state = { userId: USER, needed: true, landing: null };
    expect(
      syncFirstAccess(state, USER, () => {
        throw new Error('riletto');
      }),
    ).toBe(state);
  });

  it('cambiato utente rilegge, e non porta nessuno dov’era diretto quello prima', async () => {
    await markRestored(db, USER);
    expect(syncFirstAccess(none, USER, read)).toEqual({
      userId: USER,
      needed: true,
      landing: null,
    });
    expect(
      syncFirstAccess({ userId: USER, needed: false, landing: '/piano' }, OTHER, read),
    ).toEqual({ userId: OTHER, needed: false, landing: null });
    expect(syncFirstAccess({ userId: USER, needed: true, landing: null }, null, read)).toEqual(none);
  });

  it('dopo "Esci e cancella" si riparte dal ripristino', async () => {
    await markRestored(db, USER);
    await skipSetup(db, USER, NOW);
    await wipePersonalData(db, USER);
    expect(firstAccessNeeded(db, USER)).toBe(false);
    await markRestored(db, USER);
    expect(firstAccessNeeded(db, USER)).toBe(true);
  });
});
