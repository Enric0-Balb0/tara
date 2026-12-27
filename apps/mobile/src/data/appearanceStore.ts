/**
 * Avatar, tema e aspetto di Oggi (RF-161, RF-162) nelle impostazioni (`user_setting`, chiave
 * `appearance`), con il nome, che resta nel profilo (`profile`, RF-160): sincronizzazione, export
 * ed eliminazione li coprono già.
 */

import { type Appearance, parseAppearance } from '@/domain/appearance';
import { cleanName, parseProfile } from '@/domain/profile';

import { changeSetting } from './changeSetting';
import { PROFILE_KEY } from './profileStore';
import type { SqlDatabase, SqlSyncReader } from './database/sql';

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

interface SavedRow {
  profile: string | null;
  appearance: string | null;
}

const SAVED = `SELECT (SELECT value FROM user_setting WHERE user_id = ? AND key = ?) AS profile,
                      (SELECT value FROM user_setting WHERE user_id = ? AND key = ?) AS appearance`;
const savedParams = (userId: string) => [userId, PROFILE_KEY, userId, APPEARANCE_KEY];

const fromSaved = (row: SavedRow | null): Personalization => ({
  name: parseProfile(row?.profile ?? null)?.name ?? null,
  appearance: parseAppearance(row?.appearance ?? null),
});

/**
 * Nome e scelte salvate. Sincrona come il consenso: il tema decide già la prima schermata, e
 * leggerlo dopo farebbe lampeggiare quello sbagliato.
 */
export function savedPersonalization(db: SqlSyncReader, userId: string): Personalization {
  return fromSaved(db.getFirstSync<SavedRow>(SAVED, ...savedParams(userId)));
}

/** Come `savedPersonalization`, senza fermare l'app: per rileggere quando si vede già qualcosa. */
export async function rereadPersonalization(
  db: SqlDatabase,
  userId: string,
): Promise<Personalization> {
  return fromSaved(await db.getFirstAsync<SavedRow>(SAVED, ...savedParams(userId)));
}

/** Salva le sole scelte cambiate, sopra quelle già salvate. */
export function changeAppearance(
  db: SqlDatabase,
  userId: string,
  change: Partial<Appearance>,
  now: Date,
): Promise<void> {
  return changeSetting(db, userId, APPEARANCE_KEY, change, now);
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
  return changeSetting(db, userId, PROFILE_KEY, { name: cleanName(name) }, now);
}
