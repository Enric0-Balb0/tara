/**
 * Consenso esplicito al trattamento dei dati di salute (RNF-09a), con la dichiarazione di
 * avere almeno 18 anni. Vale per una versione dell'informativa: se l'informativa cambia,
 * il consenso si chiede di nuovo. Testo e registrazione: docs/privacy/consenso.md.
 */

/** Uguale alla prima riga `Versione:` di docs/privacy/informativa.md (lo verifica un test). */
export const CURRENT_POLICY_VERSION = '2026-11-28';

export type ConsentPurpose = 'health_data';

/** Una riga di `consent_record`: append-only, la revoca valorizza `revoked_at`. */
export interface ConsentRow {
  id: string;
  user_id: string;
  purpose: ConsentPurpose;
  policy_version: string;
  /** Versione dell'app che ha registrato il consenso; null prima della migrazione 16. */
  app_version: string | null;
  /** 1 se l'utente ha dichiarato di avere almeno 18 anni. */
  age_confirmed: number;
  granted_at: string;
  revoked_at: string | null;
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
}

/**
 * true se l'app deve chiedere il consenso prima di aprirsi: nessun consenso, revocato,
 * eliminato, senza i 18 anni o dato per un'altra versione dell'informativa.
 */
export function needsConsent(latest: ConsentRow | null, version: string): boolean {
  if (latest === null) return true;
  return (
    latest.revoked_at !== null ||
    latest.deleted_at !== null ||
    latest.age_confirmed !== 1 ||
    latest.policy_version !== version
  );
}
