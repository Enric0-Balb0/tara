import { beforeEach, describe, expect, it } from 'vitest';

import { macroColorChoice, setMacroColorChoice } from './macroColorsStore';
import { initDatabase } from './database/schema';
import type { SqlDatabase } from './database/sql';
import { openTestDatabase } from './testing/nodeDatabase';

const USER = '0195f1a2-0000-7000-8000-000000000001';
const OTHER = '0195f1a2-0000-7000-8000-000000000002';
const NOW = new Date('2026-11-28T08:00:00.000Z');
const later = (minutes: number) => new Date(NOW.getTime() + minutes * 60_000);

let db: SqlDatabase;

beforeEach(async () => {
  db = openTestDatabase();
  await initDatabase(db);
});

async function stored(user = USER) {
  return db.getFirstAsync<{ value: string; updated_at: string }>(
    "SELECT value, updated_at FROM user_setting WHERE user_id = ? AND key = 'macro_colors'",
    user,
  );
}

describe('colori dei macro', () => {
  it('senza scelte sono tutti predefiniti', async () => {
    expect(await macroColorChoice(db, USER)).toEqual({});
  });

  it('salva la scelta per utente, in JSON sotto macro_colors', async () => {
    await setMacroColorChoice(db, USER, { protein: 'fucsia' }, NOW);
    expect(await macroColorChoice(db, USER)).toEqual({ protein: 'fucsia' });
    expect(await macroColorChoice(db, OTHER)).toEqual({});
    expect(await stored()).toEqual({
      value: '{"protein":"fucsia"}',
      updated_at: NOW.toISOString(),
    });

    await setMacroColorChoice(db, USER, { protein: 'rosa', fat: 'ambra' }, later(1));
    expect(await macroColorChoice(db, USER)).toEqual({ protein: 'rosa', fat: 'ambra' });
    expect((await stored())?.updated_at).toBe(later(1).toISOString());
  });

  it('tornare ai predefiniti salva una scelta vuota, che la sincronizzazione porterà', async () => {
    await setMacroColorChoice(db, USER, { carbs: 'ciano' }, NOW);
    await setMacroColorChoice(db, USER, {}, later(1));
    expect(await stored()).toEqual({ value: '{}', updated_at: later(1).toISOString() });
    expect(await macroColorChoice(db, USER)).toEqual({});
  });

  it('rifiuta una tinta che non è nella tavolozza del macro', async () => {
    await expect(setMacroColorChoice(db, USER, { carbs: 'ambra' }, NOW)).rejects.toThrow(/tinta/i);
    expect(await stored()).toBeNull();
  });

  it('un valore rovinato o una tinta sparita tornano ai predefiniti', async () => {
    await db.runAsync(
      "INSERT INTO user_setting (user_id, key, value, updated_at) VALUES (?, 'macro_colors', ?, ?)",
      USER,
      'non json',
      NOW.toISOString(),
    );
    expect(await macroColorChoice(db, USER)).toEqual({});
    await db.runAsync(
      'UPDATE user_setting SET value = ? WHERE user_id = ?',
      '{"protein":"sparita","fiber":"menta"}',
      USER,
    );
    expect(await macroColorChoice(db, USER)).toEqual({ fiber: 'menta' });
  });
});
