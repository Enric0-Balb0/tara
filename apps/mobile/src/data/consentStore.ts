/**
 * Consenso ai dati di salute (RNF-09a) sul telefono. Le righe non si sovrascrivono: ogni
 * consenso è una riga nuova e la revoca segna `revoked_at`, così resta la prova di chi ha
 * acconsentito, a quale versione dell'informativa e quando (art. 7.1 GDPR).
 */

import { type ConsentRow, CURRENT_POLICY_VERSION } from '@/domain/consent';
import { newId } from '@/domain/ids';

import type { SqlDatabase, SqlSyncReader } from './sql';

/**
 * Registra il consenso alla versione corrente dell'informativa, con la dichiarazione dei 18
 * anni e la versione dell'app (null se non è disponibile).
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
     VALUES (?, ?, 'health_data', ?, ?, 1, ?, ?, ?)`,
    newId(now.getTime()),
    userId,
    CURRENT_POLICY_VERSION,
    appVersion,
    stamp,
    stamp,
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
 * Il consenso che conta per l'utente, o null: uno attivo per questa versione dell'informativa, se
 * c'è, altrimenti l'ultimo. Sincrona, come la sessione: la guardia di `_layout.tsx` decide al
 * primo render, senza mostrare Oggi per un istante a chi non ha ancora acconsentito.
 *
 * L'ultimo è l'ultimo inserito (rowid), non quello con l'ora più recente: con l'orologio del
 * telefono spostato indietro un consenso nuovo vale lo stesso. Da solo non basta: su un telefono
 * nuovo il ripristino inserisce i consensi vecchi dopo quello appena dato.
 */
export function latestConsent(
  db: SqlSyncReader,
  userId: string,
  policyVersion: string = CURRENT_POLICY_VERSION,
): ConsentRow | null {
  return db.getFirstSync<ConsentRow>(
    `SELECT * FROM consent_record
     WHERE user_id = ? AND purpose = 'health_data' AND deleted_at IS NULL
     ORDER BY (policy_version = ? AND revoked_at IS NULL) DESC, rowid DESC LIMIT 1`,
    userId,
    policyVersion,
  );
}
