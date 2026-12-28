/**
 * Consenso ai dati di salute (RNF-09a) sul telefono. Le righe non si sovrascrivono: ogni
 * consenso è una riga nuova e la revoca segna `revoked_at`, così resta la prova di chi ha
 * acconsentito, a quale versione dell'informativa e quando (art. 7.1 GDPR).
 */

import { type ConsentRow, CURRENT_POLICY_VERSION } from '@/domain/consent';
import { newId } from '@/domain/ids';

import type { SqlDatabase, SqlSyncReader } from '../database/sql';

/**
 * Registra il consenso alla versione corrente dell'informativa, con la dichiarazione dei 18
 * anni e la versione dell'app (null se non è disponibile).
 *
 * `granted_at` è l'ora letta sul telefono, ed è la prova. `created_at` non viene mai prima
 * dell'ultima revoca nota: con l'orologio indietro il consenso appena dato sembrerebbe già
 * revocato (`latestConsent`) e si chiederebbe all'infinito.
 */
export async function grantConsent(
  db: SqlDatabase,
  userId: string,
  now: Date,
  appVersion: string | null,
): Promise<void> {
  const stamp = now.toISOString();
  await db.runAsync(
    `INSERT INTO consent_record (id, user_id, purpose, policy_version, app_version,
       age_confirmed, granted_at, created_at, updated_at)
     VALUES (?, ?, 'health_data', ?, ?, 1, ?,
       max(?, coalesce((SELECT max(revoked_at) FROM consent_record
         WHERE user_id = ? AND purpose = 'health_data'), '')), ?)`,
    newId(now.getTime()),
    userId,
    CURRENT_POLICY_VERSION,
    appVersion,
    stamp,
    stamp,
    userId,
    stamp,
  );
}

/** Revoca i consensi attivi dell'utente; false se non ce n'era nessuno. */
export async function revokeConsent(db: SqlDatabase, userId: string, now: Date): Promise<boolean> {
  const stamp = now.toISOString();
  const result = await db.runAsync(
    `UPDATE consent_record SET revoked_at = ?, updated_at = ?
     WHERE user_id = ? AND purpose = 'health_data' AND revoked_at IS NULL AND deleted_at IS NULL`,
    stamp,
    stamp,
    userId,
  );
  return result.changes > 0;
}

/**
 * L'ultimo consenso ancora valido a qualunque versione, altrimenti l'ultimo revocato: è ciò che
 * la schermata del consenso racconta ("L’ultimo è del…", "Consenso revocato il…"). Non decide se
 * l'app si apre: quello è `latestConsent`, che va per ordine di inserimento. Qui l'ordine è quello
 * delle date, perché su un telefono nuovo le righe vecchie arrivano dal server per ultime.
 */
export function lastConsent(db: SqlSyncReader, userId: string): ConsentRow | null {
  return db.getFirstSync<ConsentRow>(
    `SELECT * FROM consent_record AS given
     WHERE user_id = ? AND purpose = 'health_data' AND deleted_at IS NULL
       AND (revoked_at IS NOT NULL OR NOT EXISTS (
         SELECT 1 FROM consent_record AS other
         WHERE other.user_id = given.user_id AND other.purpose = given.purpose
           AND other.revoked_at > given.created_at))
     ORDER BY (revoked_at IS NULL) DESC, coalesce(revoked_at, created_at) DESC LIMIT 1`,
    userId,
  );
}

/**
 * Il consenso che conta per l'utente, o null: uno attivo per questa versione dell'informativa, se
 * c'è, altrimenti l'ultimo. Sincrona, come la sessione: la guardia di `_layout.tsx` decide al
 * primo render, senza mostrare Oggi per un istante a chi non ha ancora acconsentito.
 *
 * L'ultimo è l'ultimo inserito (rowid), non quello con l'ora più recente: con l'orologio del
 * telefono spostato indietro un consenso nuovo vale lo stesso. Da solo non basta: su un telefono
 * nuovo il ripristino inserisce i consensi vecchi dopo quello appena dato.
 *
 * Una riga attiva con una revoca successiva non conta: chi ha revocato su un altro telefono
 * poteva non averla ancora ricevuta, e la revoca vale per l'utente, non per una riga (spec 6.9).
 */
export function latestConsent(
  db: SqlSyncReader,
  userId: string,
  policyVersion: string = CURRENT_POLICY_VERSION,
): ConsentRow | null {
  return db.getFirstSync<ConsentRow>(
    `SELECT * FROM consent_record AS given
     WHERE user_id = ? AND purpose = 'health_data' AND deleted_at IS NULL
       AND (revoked_at IS NOT NULL OR NOT EXISTS (
         SELECT 1 FROM consent_record AS other
         WHERE other.user_id = given.user_id AND other.purpose = given.purpose
           AND other.revoked_at > given.created_at))
     ORDER BY (policy_version = ? AND revoked_at IS NULL) DESC, rowid DESC LIMIT 1`,
    userId,
    policyVersion,
  );
}
