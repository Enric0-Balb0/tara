/**
 * Avatar, tema e aspetto di Oggi (RF-161, RF-162) nelle impostazioni (`user_setting`, chiave
 * `appearance`), con il nome, che resta nel profilo (`profile`, RF-160): sincronizzazione, export
 * ed eliminazione li coprono già.
 */

import { type Appearance, parseAppearance } from '@/domain/appearance';
import { cleanName, parseProfile } from '@/domain/profile';

import { IMPLICIT_AT } from './planFoodsStore';
import { PROFILE_KEY } from './profileStore';
import type { SqlDatabase, SqlSyncReader } from './sql';
import { initialPullKey } from './syncRestore';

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

/** Solo campi semplici: un oggetto annidato `json_patch` lo unirebbe invece di sostituirlo. */
type FlatChange = Readonly<
  Record<string, string | number | boolean | null | readonly string[] | undefined>
>;

/**
 * Cambia alcuni campi di un'impostazione che è un oggetto JSON (null toglie il campo): quelli che
 * questa versione non conosce, scritti da una più nuova su un altro telefono, restano; un valore
 * illeggibile si sostituisce.
 *
 * È una sola istruzione, senza leggere prima: così aspetta chi sta scrivendo (`busy_timeout`)
 * invece di fallire subito, e il ripristino non può finire tra la lettura e la scrittura. La riga
 * si scrive intera e vince la più recente: prima del primo ripristino quella vera può essere
 * ancora sul server, quindi si tiene l'istante che c'è, o il più vecchio possibile
 * (`IMPLICIT_AT`), e se arriva quella del server vince lei.
 *
 * Senza un consenso registrato non scrive: chi usa l'app ne ha sempre uno, e `wipePersonalData`
 * lo toglie per primo. Un nome in attesa si salva da solo, anche a pulizia iniziata o finita
 * (l'account eliminato da un altro telefono), e non deve restare qui.
 */
async function changeSetting(
  db: SqlDatabase,
  userId: string,
  key: string,
  change: FlatChange,
  now: Date,
): Promise<void> {
  // La modifica si passa due volte: in `excluded.value` i null sono già spariti, e "torna alle
  // iniziali" non toglierebbe niente.
  const patch = JSON.stringify(change);
  await db.runAsync(
    `INSERT INTO user_setting (user_id, key, value, updated_at)
     SELECT ?, ?, json_patch('{}', ?),
       CASE WHEN EXISTS (SELECT 1 FROM sync_state WHERE key = ? AND value = '1') THEN ? ELSE ? END
     WHERE EXISTS (SELECT 1 FROM consent_record WHERE user_id = ?)
     ON CONFLICT (user_id, key) DO UPDATE SET
       value = json_patch(
         CASE WHEN NOT json_valid(user_setting.value) THEN '{}'
              WHEN json_type(user_setting.value) = 'object' THEN user_setting.value
              ELSE '{}' END, ?),
       updated_at = CASE WHEN EXISTS (SELECT 1 FROM sync_state WHERE key = ? AND value = '1')
                         THEN excluded.updated_at ELSE user_setting.updated_at END`,
    userId,
    key,
    patch,
    initialPullKey(userId),
    now.toISOString(),
    IMPLICIT_AT,
    userId,
    patch,
    initialPullKey(userId),
  );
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
