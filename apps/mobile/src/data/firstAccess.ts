/**
 * Quando compare il primo accesso guidato (RF-160), senza React: `FirstAccessProvider` lo usa a
 * ogni render, i test lo provano sul database vero.
 */

import { parseProfile } from '@/domain/profile';

import { PROFILE_KEY } from './profileStore';
import type { SqlSyncReader } from './sql';
import { restoreOutcome } from './syncRestore';

/**
 * Se mostrare il questionario: il ripristino è finito, non c'è un profilo e nessun tipo di
 * giornata ha mai avuto un target. Sincrona, come il consenso: la guardia di `_layout.tsx` apre
 * subito la schermata giusta.
 *
 * Senza rete il ripristino finisce quando Oggi smette di aspettarlo: vale solo con `waited`,
 * perché a ogni avvio Oggi lo riprova, e i dati che arrivano possono dire che non serve.
 */
export function firstAccessNeeded(db: SqlSyncReader, userId: string, waited = false): boolean {
  const restore = restoreOutcome(db, userId);
  if (restore === null || (restore === 'offline' && !waited)) return false;
  const found = db.getFirstSync<{ profile: string | null; targets: number }>(
    `SELECT (SELECT value FROM user_setting WHERE user_id = ? AND key = ?) AS profile,
       EXISTS (SELECT 1 FROM day_type_target AS g
               JOIN day_type AS t ON t.id = g.day_type_id AND t.user_id = g.user_id
                    AND t.deleted_at IS NULL
               WHERE g.user_id = ? AND g.deleted_at IS NULL
                 AND coalesce(g.kcal, g.protein_g, g.carbs_g, g.fat_g) IS NOT NULL) AS targets`,
    userId,
    PROFILE_KEY,
    userId,
  );
  return found?.targets === 0 && parseProfile(found.profile) === null;
}

export interface FirstAccessState {
  userId: string | null;
  needed: boolean;
  /** Dove andare quando il questionario si chiude; null: Oggi. */
  landing: '/piano' | null;
}

/** Lo stato per l'utente di adesso: lo stesso oggetto se non è cambiato, altrimenti riletto. */
export function syncFirstAccess(
  state: FirstAccessState,
  userId: string | null,
  read: (userId: string) => boolean,
): FirstAccessState {
  if (state.userId === userId) return state;
  return { userId, needed: userId !== null && read(userId), landing: null };
}
