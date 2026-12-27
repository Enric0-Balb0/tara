/**
 * Colori dei macro scelti dall'utente (RF-59), nelle impostazioni (`user_setting`, chiave
 * `macro_colors`): JSON `{ protein?, carbs?, fat?, fiber? }` con l'id della tinta.
 */

import { MACRO_TOKENS } from '@/theme/colors';
import { type MacroColorChoice, parseMacroColorChoice } from '@/theme/macroColors';

import type { SqlDatabase } from './database/sql';

const KEY = 'macro_colors';

/** La scelta salvata; un valore rovinato o una tinta che non c'è più tornano al predefinito. */
export async function macroColorChoice(db: SqlDatabase, userId: string): Promise<MacroColorChoice> {
  const row = await db.getFirstAsync<{ value: string }>(
    'SELECT value FROM user_setting WHERE user_id = ? AND key = ?',
    userId,
    KEY,
  );
  if (!row) return {};
  try {
    return parseMacroColorChoice(JSON.parse(row.value));
  } catch {
    // Valore rovinato: si torna ai predefiniti.
    return {};
  }
}

/**
 * Salva la scelta. Tutti predefiniti salva `{}` invece di cancellare la riga: la
 * sincronizzazione porterà anche il ritorno ai predefiniti.
 */
export async function setMacroColorChoice(
  db: SqlDatabase,
  userId: string,
  choice: MacroColorChoice,
  now: Date,
): Promise<void> {
  const valid = parseMacroColorChoice(choice);
  for (const macro of MACRO_TOKENS) {
    if (choice[macro] !== undefined && valid[macro] === undefined) {
      throw new Error(`La tinta «${choice[macro]}» non è nella tavolozza di ${macro}`);
    }
  }
  await db.runAsync(
    `INSERT INTO user_setting (user_id, key, value, updated_at) VALUES (?, ?, ?, ?)
     ON CONFLICT (user_id, key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
    userId,
    KEY,
    JSON.stringify(valid),
    now.toISOString(),
  );
}
