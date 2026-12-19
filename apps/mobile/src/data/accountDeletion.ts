/**
 * Eliminazione dell'account (RNF-09b): `DELETE /v1/me` cancella sul server i dati e l'utente di
 * Supabase Auth (204, idempotente). Solo dopo il 204 si pulisce il telefono e si esce: con
 * un errore non si tocca niente, così l'utente può riprovare con i dati ancora al loro posto.
 */

export type DeleteAccountResult =
  | { kind: 'ok' }
  | {
      kind: 'failed';
      reason: 'offline' | 'unauthorized' | 'not_configured' | 'server';
    };

export interface DeleteAccountOptions {
  apiUrl: string;
  fetch?: typeof globalThis.fetch;
}

/** Il `detail` con cui il server dice che manca la chiave dell'Admin API di Supabase. */
const NOT_CONFIGURED_DETAIL = 'Cancellazione non configurata';

/** Parola da scrivere nella seconda conferma. */
export const CONFIRM_WORD = 'ELIMINA';

export function isDeletionConfirmed(typed: string): boolean {
  return typed.trim().toUpperCase() === CONFIRM_WORD;
}

async function detailOf(response: Response): Promise<string | null> {
  try {
    const body: unknown = await response.json();
    if (typeof body !== 'object' || body === null) return null;
    const { detail } = body as Record<string, unknown>;
    return typeof detail === 'string' ? detail : null;
  } catch {
    return null;
  }
}

export async function deleteAccount(
  accessToken: string,
  { apiUrl, fetch = globalThis.fetch }: DeleteAccountOptions,
): Promise<DeleteAccountResult> {
  let response: Response;
  try {
    response = await fetch(`${apiUrl.replace(/\/+$/, '')}/v1/me`, {
      method: 'DELETE',
      headers: {
        Accept: 'application/json',
        Authorization: `Bearer ${accessToken}`,
      },
    });
  } catch {
    return { kind: 'failed', reason: 'offline' };
  }
  // 410: il server aveva già eliminato l'account (un 204 perso, o un nuovo tentativo dopo una
  // pulizia del telefono non riuscita): il lavoro è fatto, resta il telefono.
  if (response.status === 204 || response.status === 410) return { kind: 'ok' };
  if (response.status === 401) return { kind: 'failed', reason: 'unauthorized' };
  if (response.status === 503 && (await detailOf(response)) === NOT_CONFIGURED_DETAIL) {
    return { kind: 'failed', reason: 'not_configured' };
  }
  return { kind: 'failed', reason: 'server' };
}

/**
 * Il token al momento della richiesta: `getSession` di supabase-js lo rinnova se è scaduto, a
 * differenza della sessione tenuta nello stato di React. Null se manca o la lettura fallisce.
 */
export async function freshAccessToken(
  getSession: () => Promise<{ data: { session: { access_token: string } | null } }>,
): Promise<string | null> {
  try {
    const { data } = await getSession();
    return data.session?.access_token ?? null;
  } catch {
    return null;
  }
}

export type DeletionOutcome =
  | { kind: 'deleted' }
  | { kind: 'deleted_local_failed'; cause: unknown }
  | Extract<DeleteAccountResult, { kind: 'failed' }>;

/**
 * Elimina sul server e, solo con un 204, pulisce il telefono ed esce. Se la pulizia locale
 * fallisce dopo il 204 l'account non esiste più: lo si dice, con la causa per il log.
 */
export async function runAccountDeletion(steps: {
  remove: () => Promise<DeleteAccountResult>;
  wipeAndSignOut: () => Promise<void>;
}): Promise<DeletionOutcome> {
  const result = await steps.remove();
  if (result.kind === 'failed') return result;
  try {
    await steps.wipeAndSignOut();
  } catch (cause) {
    return { kind: 'deleted_local_failed', cause };
  }
  return { kind: 'deleted' };
}

/**
 * Testo dell'avviso per un'eliminazione che non è andata fino in fondo. Vale anche senza
 * consenso, dove il Profilo non è raggiungibile: dopo il 204 riprovare ripete la pulizia del
 * telefono (il server risponde di nuovo 204), e "Esci e cancella i dati" c'è nei due posti.
 */
export function deleteAccountFailure(
  outcome: Exclude<DeletionOutcome, { kind: 'deleted' }>,
): string {
  if (outcome.kind === 'deleted_local_failed') {
    return 'L’account è stato eliminato, ma non sono riuscito a cancellare i dati da questo telefono: riprova, oppure esci con «Esci e cancella i dati».';
  }
  if (outcome.reason === 'unauthorized') return 'Sessione scaduta: esci, rientra e riprova.';
  if (outcome.reason === 'not_configured') {
    return 'Cancellazione non configurata sul server: l’account non è stato eliminato.';
  }
  return 'Non è stato possibile eliminare l’account, riprova.';
}
