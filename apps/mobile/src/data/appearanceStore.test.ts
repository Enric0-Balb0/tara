import { beforeEach, describe, expect, it } from 'vitest';

import { DEFAULT_APPEARANCE } from '@/domain/appearance';

import {
  changeAppearance,
  DEFAULT_PERSONALIZATION,
  renameProfile,
  savedPersonalization,
} from './appearanceStore';
import { grantConsent } from './consentStore';
import { firstAccessNeeded } from './firstAccess';
import { IMPLICIT_AT } from './planFoodsStore';
import { exportPersonalData, wipePersonalData } from './privacyStore';
import { savedProfile, skipSetup } from './profileStore';
import { initDatabase } from './schema';
import type { SqlDatabase } from './sql';
import { applyRows, withApplying } from './syncApply';
import { runSync } from './syncEngine';
import { fakeServer } from './testing/fakeSyncServer';
import { openTestDatabase } from './testing/nodeDatabase';
import { markRestored } from './testing/restored';

const USER = '0195f1a2-0000-7000-8000-000000000001';
const OTHER = '0195f1a2-0000-7000-8000-000000000002';
const NOW = new Date('2026-12-21T10:00:00.000Z');
const later = (minutes: number) => new Date(NOW.getTime() + minutes * 60_000);

let db: SqlDatabase;

beforeEach(async () => {
  db = openTestDatabase();
  await initDatabase(db);
  await markRestored(db, USER, OTHER);
});

const stored = (key: string, user = USER) =>
  db.getFirstAsync<{ value: string; updated_at: string }>(
    'SELECT value, updated_at FROM user_setting WHERE user_id = ? AND key = ?',
    user,
    key,
  );

const put = (key: string, value: string) =>
  db.runAsync(
    'INSERT INTO user_setting (user_id, key, value, updated_at) VALUES (?, ?, ?, ?)',
    USER,
    key,
    value,
    NOW.toISOString(),
  );

const sync = (server: ReturnType<typeof fakeServer>, now: Date) =>
  runSync(db, {
    userId: USER,
    getToken: async () => 'tok',
    apiUrl: 'http://api.test',
    now: () => now,
    fetch: server.fetch,
  });

describe('aspetto (RF-161, RF-162)', () => {
  it('senza scelte sono i predefiniti', () => {
    expect(savedPersonalization(db, USER)).toEqual(DEFAULT_PERSONALIZATION);
  });

  it('si salva per utente, un campo alla volta', async () => {
    await changeAppearance(db, USER, { avatar: 'disco', avatar_color: 'notte' }, NOW);
    await changeAppearance(db, USER, { theme: 'light' }, later(1));
    expect(savedPersonalization(db, USER).appearance).toEqual({
      ...DEFAULT_APPEARANCE,
      avatar: 'disco',
      avatar_color: 'notte',
      theme: 'light',
    });
    expect((await stored('appearance'))?.updated_at).toBe(later(1).toISOString());
    expect(savedPersonalization(db, OTHER)).toEqual(DEFAULT_PERSONALIZATION);
  });

  it('tiene i campi di una versione più nuova, e sostituisce un JSON illeggibile', async () => {
    await put('appearance', '{"theme":"amoled","font":"grande"}');
    await changeAppearance(db, USER, { goals: 'remaining' }, NOW);
    expect(JSON.parse((await stored('appearance'))!.value)).toEqual({
      theme: 'amoled',
      font: 'grande',
      goals: 'remaining',
    });
    await db.runAsync("UPDATE user_setting SET value = 'boh'");
    await changeAppearance(db, USER, { column: 'fat' }, NOW);
    expect((await stored('appearance'))?.value).toBe('{"column":"fat"}');
  });

  it('va in coda per la sync, sta nell’export e sparisce con la pulizia', async () => {
    await changeAppearance(db, USER, { hidden: ['water'] }, NOW);
    expect(
      await db.getAllAsync(
        "SELECT row_key FROM sync_outbox WHERE user_id = ? AND table_name = 'user_setting'",
        USER,
      ),
    ).toEqual([{ row_key: '["appearance"]' }]);
    const { tables } = await exportPersonalData(db, USER, NOW);
    expect(tables.user_setting).toMatchObject([
      { key: 'appearance', value: '{"hidden":["water"]}' },
    ]);
    await wipePersonalData(db, USER);
    expect(savedPersonalization(db, USER)).toEqual(DEFAULT_PERSONALIZATION);
  });

  it('un giro di sync la manda al server, e porta quella scelta su un altro telefono', async () => {
    await grantConsent(db, USER, NOW, null);
    await changeAppearance(db, USER, { avatar: 'uovo' }, NOW);
    const server = fakeServer();
    expect((await sync(server, NOW)).kind).toBe('ok');
    const sent = server.live('user_setting').find(({ key }) => key === 'appearance');
    expect(sent?.value).toBe('{"avatar":"uovo"}');

    server.put('user_setting', {
      user_id: USER,
      key: 'appearance',
      value: '{"avatar":"banana","theme":"dark"}',
      updated_at: later(5).toISOString(),
    });
    expect((await sync(server, later(6))).kind).toBe('ok');
    expect(savedPersonalization(db, USER).appearance).toMatchObject({
      avatar: 'banana',
      theme: 'dark',
    });
  });
});

describe('nome', () => {
  it('cambia solo il nome: misure, data del questionario e campi sconosciuti restano', async () => {
    const profile = { goal: 'cut', activity: 'nuova', target_kg: 75, done_at: 'ieri' };
    await put('profile', JSON.stringify(profile));
    await renameProfile(db, USER, '  Marco ', later(1));
    expect(JSON.parse((await stored('profile'))!.value)).toEqual({ ...profile, name: 'Marco' });
    expect(savedPersonalization(db, USER).name).toBe('Marco');
    await renameProfile(db, USER, '   ', later(2));
    expect(JSON.parse((await stored('profile'))!.value)).toEqual(profile);
    expect(savedPersonalization(db, USER).name).toBeNull();
  });

  it('non fa tornare il primo accesso a chi l’ha saltato', async () => {
    await skipSetup(db, USER, NOW);
    await renameProfile(db, USER, 'Marco', later(1));
    expect(firstAccessNeeded(db, USER)).toBe(false);
  });

  it('non lo toglie a chi deve ancora vederlo, e "Salta" tiene il nome', async () => {
    await renameProfile(db, USER, 'Marco', NOW);
    await changeAppearance(db, USER, { avatar: 'disco' }, NOW);
    expect(firstAccessNeeded(db, USER)).toBe(true);
    await skipSetup(db, USER, later(1));
    expect(firstAccessNeeded(db, USER)).toBe(false);
    expect((await savedProfile(db, USER))?.name).toBe('Marco');
  });
});

// Su un telefono nuovo, senza rete: profilo e scelte veri sono ancora sul server.
describe('prima del primo ripristino', () => {
  beforeEach(() => db.runAsync('DELETE FROM sync_state'));

  const arrive = (key: string, value: string) =>
    withApplying(db, async (txn) => {
      const row = { user_id: USER, key, value, updated_at: '2026-12-01T10:00:00.000Z' };
      await applyRows(txn, USER, [{ table: 'user_setting', row }], { now: NOW });
    });

  it('nome e avatar scelti qui non coprono quelli del server', async () => {
    await renameProfile(db, USER, 'M', NOW);
    await renameProfile(db, USER, 'Marco', later(1));
    await changeAppearance(db, USER, { theme: 'dark' }, NOW);
    expect((await stored('profile'))?.updated_at).toBe(IMPLICIT_AT);
    await arrive('profile', '{"name":"Enrico","goal":"bulk","done_at":"ieri"}');
    await arrive('appearance', '{"avatar":"disco"}');
    expect((await savedProfile(db, USER))?.goal).toBe('bulk');
    expect(savedPersonalization(db, USER)).toMatchObject({
      name: 'Enrico',
      appearance: { avatar: 'disco', theme: 'system' },
    });
  });

  it('se il server non ha niente, restano', async () => {
    await renameProfile(db, USER, 'Marco', NOW);
    expect(savedPersonalization(db, USER).name).toBe('Marco');
  });
});
