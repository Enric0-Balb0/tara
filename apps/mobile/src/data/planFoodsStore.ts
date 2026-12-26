/**
 * "Alimenti nel piano" (RF-130): se il piano ha anche gli alimenti di ogni pasto, oltre a target
 * e pasti. Sta nelle impostazioni (`user_setting`, chiave `plan_foods`, JSON `true` o `false`),
 * quindi si sincronizza. Spegnerlo nasconde gli alimenti del piano, nel Piano e in Oggi, ma non
 * ne tocca nessuno: riacceso, tornano.
 */

import type { SqlDatabase } from './database/sql';

const KEY = 'plan_foods';

/**
 * L'istante di una scelta implicita (`keepPlanFoods`, `skipSetup`) o fatta prima del primo
 * ripristino (nome e aspetto, `changeSetting` in `appearanceStore`): il più vecchio possibile, così
 * perde contro qualunque scelta vera, anche fatta prima su un altro telefono e non ancora arrivata. Il
 * contratto lo ammette (il server rifiuta solo gli istanti nel futuro e non purga mai
 * `user_setting`), e la coda di invio usa un istante suo.
 */
export const IMPLICIT_AT = '1970-01-01T00:00:00.000Z';

/** Le voci del piano dell'utente, anche di un pasto archiviato: torna quando si ripristina. */
const PLAN_ITEMS = `SELECT 1 FROM plan_item AS p
  JOIN day_type AS t ON t.id = p.day_type_id AND t.user_id = p.user_id AND t.deleted_at IS NULL
  WHERE p.user_id = ? AND p.deleted_at IS NULL`;

export interface PlanFoods {
  enabled: boolean;
  /** Ci sono alimenti nel piano, in vista o nascosti: spento, si dice che restano salvati. */
  hasItems: boolean;
}

/**
 * La scelta dell'utente. Chi non l'ha mai fatta li ha accesi se il piano ha già degli alimenti
 * (c'erano prima dell'interruttore), altrimenti spenti.
 */
export async function planFoods(db: SqlDatabase, userId: string): Promise<PlanFoods> {
  const row = await db.getFirstAsync<{ value: string | null; has_items: number }>(
    `SELECT (SELECT value FROM user_setting WHERE user_id = ? AND key = ?) AS value,
            EXISTS (${PLAN_ITEMS}) AS has_items`,
    userId,
    KEY,
    userId,
  );
  const hasItems = row?.has_items === 1;
  // Un valore che non è né true né false vale come nessuna scelta.
  const choice = row?.value === 'true' ? true : row?.value === 'false' ? false : null;
  return { enabled: choice ?? hasItems, hasItems };
}

export async function setPlanFoods(
  db: SqlDatabase,
  userId: string,
  enabled: boolean,
  now: Date,
): Promise<void> {
  await db.runAsync(
    `INSERT INTO user_setting (user_id, key, value, updated_at) VALUES (?, ?, ?, ?)
     ON CONFLICT (user_id, key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
    userId,
    KEY,
    JSON.stringify(enabled),
    now.toISOString(),
  );
}

/**
 * Fissa la scelta di chi ha gli alimenti accesi senza averlo mai detto. Si chiama prima di
 * toglierne: altrimenti, via l'ultimo, l'interruttore si spegnerebbe da solo sotto le dita.
 */
export async function keepPlanFoods(db: SqlDatabase, userId: string): Promise<void> {
  await db.runAsync(
    `INSERT INTO user_setting (user_id, key, value, updated_at)
     SELECT ?, ?, 'true', ? WHERE EXISTS (${PLAN_ITEMS})
     ON CONFLICT (user_id, key) DO NOTHING`,
    userId,
    KEY,
    IMPLICIT_AT,
    userId,
  );
}
