/**
 * Cambia solo alcuni campi di un'impostazione (`user_setting`) che è un oggetto JSON: aspetto e
 * nome (`appearanceStore`), promemoria (`remindersStore`).
 */

import { IMPLICIT_AT } from './planFoodsStore';
import type { SqlDatabase } from './database/sql';
import { initialPullKey } from './sync/syncRestore';

/** Solo campi semplici: un oggetto annidato `json_patch` lo unirebbe invece di sostituirlo. */
type FlatChange = Readonly<
  Record<string, string | number | boolean | null | readonly string[] | undefined>
>;

/**
 * Cambia alcuni campi di un'impostazione che è un oggetto JSON (null toglie il campo): quelli che
 * questa versione non conosce, scritti da una più nuova su un altro telefono, restano; un valore
 * illeggibile si sostituisce.
 *
 * È una sola istruzione, senza leggere prima: così il ripristino non può finire tra la lettura e
 * la scrittura. La riga
 * si scrive intera e vince la più recente: prima del primo ripristino quella vera può essere
 * ancora sul server, quindi si tiene l'istante che c'è, o il più vecchio possibile
 * (`IMPLICIT_AT`), e se arriva quella del server vince lei.
 *
 * Senza un consenso registrato non scrive: chi usa l'app ne ha sempre uno, e `wipePersonalData`
 * lo toglie per primo. Un nome in attesa si salva da solo, anche a pulizia iniziata o finita
 * (l'account eliminato da un altro telefono), e non deve restare qui.
 */
export async function changeSetting(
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
