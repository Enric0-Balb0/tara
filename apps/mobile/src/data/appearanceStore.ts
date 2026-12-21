/**
 * Avatar, tema e aspetto di Oggi (RF-161, RF-162) nelle impostazioni (`user_setting`, chiave
 * `appearance`), con il nome, che resta nel profilo (`profile`, RF-160): sincronizzazione, export
 * ed eliminazione li coprono già.
 */

import { type Appearance, mergeAppearance, parseAppearance } from '@/domain/appearance';
import { cleanName, mergeProfile, parseProfile } from '@/domain/profile';

import { IMPLICIT_AT } from './planFoodsStore';
import { PROFILE_KEY } from './profileStore';
import type { SqlDatabase, SqlSyncReader } from './sql';
import { initialPullDone } from './syncRestore';

export const APPEARANCE_KEY = 'appearance';

/** Come si presenta l'app all'utente: il suo nome e le sue scelte. */
export interface Personalization {
  name: string | null;
  appearance: Appearance;
}

/** Senza utente, o senza scelte. */
export const DEFAULT_PERSONALIZATION: Personalization = {
  name: null,
  appearance: parseAppearance(null),
};

/**
 * Nome e scelte salvate. Sincrona come il consenso: il tema decide già la prima schermata, e
 * leggerlo dopo farebbe lampeggiare quello sbagliato.
 */
export function savedPersonalization(db: SqlSyncReader, userId: string): Personalization {
  const row = db.getFirstSync<{ profile: string | null; appearance: string | null }>(
    `SELECT (SELECT value FROM user_setting WHERE user_id = ? AND key = ?) AS profile,
            (SELECT value FROM user_setting WHERE user_id = ? AND key = ?) AS appearance`,
    userId,
    PROFILE_KEY,
    userId,
    APPEARANCE_KEY,
  );
  return {
    name: parseProfile(row?.profile ?? null)?.name ?? null,
    appearance: parseAppearance(row?.appearance ?? null),
  };
}

/**
 * Cambia un'impostazione che è un oggetto JSON. La riga si scrive intera e vince la più recente:
 * prima del primo ripristino quella vera può essere ancora sul server, quindi si tiene l'istante
 * che c'è, o il più vecchio possibile (`IMPLICIT_AT`), e se arriva quella del server vince lei.
 */
async function changeSetting(
  db: SqlDatabase,
  userId: string,
  key: string,
  change: (stored: string | null) => string,
  now: Date,
): Promise<void> {
  const restored = await initialPullDone(db, userId);
  await db.withTransactionAsync(async () => {
    const row = await db.getFirstAsync<{ value: string; updated_at: string }>(
      'SELECT value, updated_at FROM user_setting WHERE user_id = ? AND key = ?',
      userId,
      key,
    );
    await db.runAsync(
      `INSERT INTO user_setting (user_id, key, value, updated_at) VALUES (?, ?, ?, ?)
       ON CONFLICT (user_id, key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
      userId,
      key,
      change(row?.value ?? null),
      restored ? now.toISOString() : (row?.updated_at ?? IMPLICIT_AT),
    );
  });
}

/** Salva le sole scelte cambiate, sopra quelle già salvate. */
export function changeAppearance(
  db: SqlDatabase,
  userId: string,
  change: Partial<Appearance>,
  now: Date,
): Promise<void> {
  return changeSetting(
    db,
    userId,
    APPEARANCE_KEY,
    (stored) => mergeAppearance(stored, change),
    now,
  );
}

/**
 * Cambia il nome nel profilo; vuoto lo toglie. Obiettivo, misure e la data del questionario
 * restano, quindi il primo accesso guidato non salta e non torna.
 */
export function renameProfile(
  db: SqlDatabase,
  userId: string,
  name: string,
  now: Date,
): Promise<void> {
  const change = { name: cleanName(name) };
  return changeSetting(db, userId, PROFILE_KEY, (stored) => mergeProfile(stored, change), now);
}
