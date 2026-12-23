/**
 * Sessione di Supabase Auth che decide se l'app è aperta (RNF-04). Conta la sessione
 * salvata sul telefono, non la sua validità in questo momento: offline, con il token
 * scaduto, supabase-js tiene la sessione ma `getSession()` e `INITIAL_SESSION` danno null.
 * Si esce solo con l'evento SIGNED_OUT, cioè con "Esci" o un rinnovo rifiutato dal server.
 */
import type { AuthChangeEvent, Session } from '@supabase/supabase-js';

/** Sessione salvata da supabase-js (JSON, già decifrato), o null se manca o è rovinata. */
export function readStoredSession(raw: string | null): Session | null {
  if (raw === null) return null;
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    return null;
  }
  if (typeof value !== 'object' || value === null) return null;
  const { access_token, refresh_token, user } = value as Record<string, unknown>;
  if (typeof access_token !== 'string' || typeof refresh_token !== 'string') return null;
  if (typeof user !== 'object' || user === null) return null;
  return value as Session;
}

/** Sessione dopo un evento di `onAuthStateChange`. */
export function nextSession(
  current: Session | null,
  event: AuthChangeEvent,
  session: Session | null,
): Session | null {
  if (event === 'SIGNED_OUT') return null;
  return session ?? current;
}

/** Il passo di "Esci" che è fallito, e se a quel punto i dati erano già stati cancellati. */
export class SignOutError extends Error {
  constructor(
    readonly step: 'wipe' | 'signOut',
    readonly wiped: boolean,
    cause: unknown,
  ) {
    super(step === 'wipe' ? 'Pulizia del telefono non riuscita' : 'Uscita non riuscita', {
      cause,
    });
    this.name = 'SignOutError';
  }
}

/**
 * Uscita, con la pulizia del telefono prima se richiesta (RNF-09b): se la pulizia fallisce
 * non si esce, così i dati non restano a metà con l'utente fuori. Ogni fallimento diventa un
 * `SignOutError` che dice quale passo è andato male.
 *
 * A ogni uscita si tolgono anche i file condivisi rimasti in cache (`clearFiles`, export e
 * immagini della giornata). Con la pulizia fanno parte di lei: se non si cancellano non si
 * esce, come per il database. In un'uscita semplice sono un tentativo: l'errore va nel log e
 * si esce lo stesso.
 */
export async function runSignOut(options: {
  wipe: boolean;
  userId: string | null;
  wipeData: (userId: string) => Promise<void>;
  clearFiles: () => Promise<void>;
  endSession: () => Promise<void>;
  /**
   * Con la pulizia, pulizia e uscita girano qui dentro: la sincronizzazione aspetta il giro in
   * corso e non ne fa partire altri, così nessuna sua scrittura arriva dopo la pulizia.
   */
  exclusive?: Exclusive;
  /**
   * Con la pulizia, pulizia e uscita girano anche qui dentro, dopo l'attesa di `exclusive`: le
   * scritture personali chieste nel frattempo sono rifiutate (`WriteGate.closeWhile`).
   */
  refuseWrites?: Exclusive;
}): Promise<void> {
  const { wipe, userId, exclusive = runNow, refuseWrites = runNow } = options;
  if (!wipe || userId === null) return signOutNow(options);
  return exclusive(() => refuseWrites(() => signOutNow(options)));
}

const runNow: Exclusive = (task) => task();

/**
 * Chi esegue un compito tenendo fermo qualcos'altro: i giri di sincronizzazione
 * (`SyncScheduler.exclusive`) o le scritture personali (`WriteGate.closeWhile`).
 */
export type Exclusive = <T>(task: () => Promise<T>) => Promise<T>;

async function signOutNow(options: {
  wipe: boolean;
  userId: string | null;
  wipeData: (userId: string) => Promise<void>;
  clearFiles: () => Promise<void>;
  endSession: () => Promise<void>;
}): Promise<void> {
  const { wipe, userId, wipeData, clearFiles, endSession } = options;
  const wiping = wipe && userId !== null;
  if (wiping) {
    try {
      await wipeData(userId);
      await clearFiles();
    } catch (error) {
      // wiped: false anche se wipeData è riuscita e clearFiles no: vuol dire "pulizia
      // incompleta", non "nulla è stato cancellato". Non si esce, e "Riprova" la ripete.
      throw new SignOutError('wipe', false, error);
    }
  } else {
    try {
      await clearFiles();
    } catch (error) {
      console.warn('File condivisi non cancellati all’uscita', error);
    }
  }
  try {
    await endSession();
  } catch (error) {
    throw new SignOutError('signOut', wiping, error);
  }
}

/** Titolo e testo dell'avviso per un'uscita non riuscita. */
export function signOutFailure(error: unknown): { title: string; message: string } {
  if (error instanceof SignOutError && error.step === 'wipe') {
    return { title: 'Non sono riuscito a cancellare i dati', message: 'Non sei uscito. Riprova.' };
  }
  if (error instanceof SignOutError && error.wiped) {
    return {
      title: 'Uscita non riuscita',
      message: 'I dati sono stati cancellati, ma non sono riuscito a farti uscire: riprova.',
    };
  }
  return { title: 'Uscita non riuscita', message: 'Non sono riuscito a farti uscire: riprova.' };
}
