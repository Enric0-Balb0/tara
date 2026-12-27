import { beforeEach, describe, expect, it, vi } from 'vitest';

import { type Appearance, DEFAULT_APPEARANCE } from '@/domain/appearance';
import { mergeProfile } from '@/domain/profile';
import { storedObject } from '@/domain/storedJson';

import {
  changeAppearance,
  DEFAULT_PERSONALIZATION,
  renameProfile,
  rereadPersonalization,
  savedPersonalization,
} from './appearanceStore';
import { grantConsent, revokeConsent } from './account/consentStore';
import { firstAccessNeeded } from './firstAccess';
import { IMPLICIT_AT } from './planFoodsStore';
import { exportPersonalData, wipePersonalData } from './account/privacyStore';
import { savedProfile, skipSetup } from './profileStore';
import { initDatabase } from './database/schema';
import type { SqlDatabase } from './database/sql';
import { applyRows, withApplying } from './sync/syncApply';
import { runSync } from './sync/syncEngine';
import { ackQueued, deviceId } from './sync/syncOutbox';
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
  // Chi è dentro l'app ha dato il consenso: senza, nome e scelte non si scrivono.
  await grantConsent(db, USER, NOW, null);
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

// Le due fusioni devono dare lo stesso oggetto: `json_patch` nel database e quella in TypeScript.
// Un campo null e uno che manca si leggono uguali, quindi si confrontano senza i null.
describe('una sola istruzione, con json_patch', () => {
  const STORED = [
    null,
    '{}',
    'boh',
    '',
    '[1]',
    'null',
    '3',
    '"testo"',
    '{"avatar":"uovo","theme":"dark","hidden":["water","fiber"]}',
    '{"avatar":null,"column":"fat","extra":null}',
    '{"font":{"size":2,"tail":null,"deep":{"a":[1,null]}},"list":[{"b":null}],"theme":"light"}',
    '{"name":"Zoë \\"Z\\" 💪 \\u00e8","goal":"cut","done_at":"ieri","altro":{"a":1}}',
  ];
  const known = (object: Record<string, unknown> | null) =>
    Object.fromEntries(Object.entries(object ?? {}).filter(([, value]) => value !== null));
  const start = async (key: string, text: string | null) => {
    await db.runAsync('DELETE FROM user_setting');
    if (text !== null) await put(key, text);
  };

  it.each<Partial<Appearance>>([
    { avatar: null },
    { avatar: 'banana', avatar_color: 'notte' },
    { hidden: [] },
    { hidden: ['water'], theme: 'system' },
  ])('l’aspetto: %j', async (change) => {
    for (const text of STORED) {
      await start('appearance', text);
      await changeAppearance(db, USER, change, NOW);
      const saved = storedObject((await stored('appearance'))!.value);
      expect(saved).not.toBeNull();
      expect(known(saved), String(text)).toEqual(known({ ...storedObject(text), ...change }));
    }
  });

  it.each(['Marco', '', 'L’"altro" 💪'])('il nome: «%s»', async (name) => {
    for (const text of STORED) {
      await start('profile', text);
      await renameProfile(db, USER, name, NOW);
      const saved = storedObject((await stored('profile'))!.value);
      expect(saved).not.toBeNull();
      const merged = storedObject(mergeProfile(text, { name: name || null }));
      expect(known(saved), String(text)).toEqual(known(merged));
    }
  });

  it('non apre transazioni, e non disturba quella della sync', async () => {
    const open = vi.spyOn(db, 'withTransactionAsync');
    await renameProfile(db, USER, 'Marco', NOW);
    await changeAppearance(db, USER, { theme: 'dark' }, NOW);
    expect(open).not.toHaveBeenCalled();
    await deviceId(db);
    const queued = await db.getAllAsync<{ rowKey: string; queuedAt: string }>(
      `SELECT row_key AS rowKey, queued_at AS queuedAt FROM sync_outbox
       WHERE table_name = 'user_setting'`,
    );
    await Promise.all([
      ackQueued(
        db,
        USER,
        queued.map((entry) => ({ table: 'user_setting', ...entry })),
      ),
      renameProfile(db, USER, 'Marco Rossi', later(1)),
    ]);
    expect(savedPersonalization(db, USER).name).toBe('Marco Rossi');
  });
});

// L'account può essere eliminato da un altro telefono mentre qui si scrive il nome: il testo in
// attesa si salva da solo, anche a pulizia iniziata o appena finita.
describe('durante la pulizia', () => {
  const left = () => db.getAllAsync('SELECT key FROM user_setting WHERE user_id = ?', USER);

  it('nome e aspetto chiesti in qualunque punto aspettano la fine e non restano', async () => {
    const open = db.withTransactionAsync;
    /** La pulizia, con `before` chiamata prima di ogni sua istruzione. */
    const wipe = (before: (step: number) => Promise<void>) => {
      let step = 0;
      const wiping: SqlDatabase = {
        ...db,
        withTransactionAsync: (task) =>
          open((txn) =>
            task({
              ...txn,
              runAsync: async (...args) => {
                await before(step++);
                return txn.runAsync(...args);
              },
            }),
          ),
      };
      return wipePersonalData(wiping, USER).then(() => step);
    };
    const total = await wipe(async () => undefined);
    expect(total).toBeGreaterThan(10);
    for (let at = 0; at <= total; at += 1) {
      await db.runAsync('DELETE FROM consent_record');
      await grantConsent(db, USER, NOW, null);
      await changeAppearance(db, USER, { avatar: 'uovo' }, NOW);
      let ask!: () => void;
      // Agganciata qui, fuori dalla transazione, come una schermata che scrive per conto suo.
      const writing = new Promise<void>((resolve) => {
        ask = resolve;
      }).then(() =>
        Promise.all([
          renameProfile(db, USER, 'Marco', NOW),
          changeAppearance(db, USER, { theme: 'dark' }, NOW),
        ]),
      );
      await wipe(async (step) => {
        if (step !== at) return;
        ask();
        // Un giro intero: le scritture sono chieste prima dell'istruzione.
        await new Promise((resolve) => setTimeout(resolve, 0));
      });
      if (at === total) ask();
      await writing;
      expect(await left(), `prima dell'istruzione ${at} di ${total}`).toEqual([]);
    }
    expect(await db.getAllAsync('SELECT * FROM sync_outbox WHERE user_id = ?', USER)).toEqual([]);
  });

  it('con il consenso revocato, ma non cancellato, si salva ancora', async () => {
    await revokeConsent(db, USER, later(1));
    await renameProfile(db, USER, 'Marco', later(1));
    expect(savedPersonalization(db, USER).name).toBe('Marco');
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
    expect((await stored('appearance'))?.updated_at).toBe(IMPLICIT_AT);
    await arrive('profile', '{"name":"Enrico","goal":"bulk","done_at":"ieri"}');
    await arrive('appearance', '{"avatar":"disco"}');
    expect((await savedProfile(db, USER))?.goal).toBe('bulk');
    expect(savedPersonalization(db, USER)).toMatchObject({
      name: 'Enrico',
      appearance: { avatar: 'disco', theme: 'system' },
    });
    expect(await rereadPersonalization(db, USER)).toEqual(savedPersonalization(db, USER));
  });

  // Il primo pull può finire mentre si scrive: conta com'è `sync_state` nella stessa istruzione.
  it('una riga già salvata tiene il suo istante, e dopo il ripristino prende quello di adesso', async () => {
    await put('appearance', '{"theme":"dark"}');
    await changeAppearance(db, USER, { avatar: 'uovo' }, later(5));
    expect((await stored('appearance'))?.updated_at).toBe(NOW.toISOString());
    await markRestored(db, OTHER);
    await changeAppearance(db, USER, { avatar: 'uovo' }, later(5));
    expect((await stored('appearance'))?.updated_at).toBe(NOW.toISOString());
    await markRestored(db, USER);
    await changeAppearance(db, USER, { avatar: 'banana' }, later(6));
    expect((await stored('appearance'))?.updated_at).toBe(later(6).toISOString());
  });

  it('se il server non ha niente, restano', async () => {
    await renameProfile(db, USER, 'Marco', NOW);
    expect(savedPersonalization(db, USER).name).toBe('Marco');
  });
});
