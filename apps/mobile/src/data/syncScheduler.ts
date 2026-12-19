/**
 * Quando sincronizzare (RNF-03, spec 6.3 e 6.13): un giro alla volta, all'avvio, quando l'app
 * torna in primo piano, 10 s dopo l'ultima scrittura e con "Sincronizza ora". Dopo un errore
 * riprova dopo 30 s, 2 min, 10 min e poi ogni 30 min, solo in primo piano.
 *
 * Logica pura, senza React né database: il giro, la lettura della coda e l'uscita arrivano
 * come dipendenze (`SyncProvider` le lega all'app). Alcuni motivi fermano i giri automatici
 * invece di riprovare:
 * - `gone`: l'account non c'è più; si cancellano i dati locali e si esce (`onGone`);
 * - `consent`: manca il consenso (sul telefono o sul server); si riparte quando torna attivo,
 *   e con un tentativo a ogni ritorno nell'app;
 * - `unauthorized`: sessione persa o token rifiutato; decide la sessione (rinnovo, ritorno
 *   nell'app), non un timer.
 */

import { unsentChangesMessage } from '@/domain/syncText';

import type { SyncFailure } from './syncApi';
import type { SyncOutcome } from './syncEngine';

export interface SyncState {
  phase: 'idle' | 'running';
  lastSuccessAt: string | null;
  /** Modifiche in coda da inviare. */
  pending: number;
  /** Modifiche rifiutate dal server, che aspettano l'utente. */
  rejected: number;
  lastFailure: SyncFailure | null;
}

/** Lo stato della coda letto dal database. `mark` cambia a ogni scrittura in coda. */
export interface OutboxStatus {
  pending: number;
  rejected: number;
  mark: string;
  lastSuccessAt: string | null;
}

export interface SchedulerDeps {
  /** Un giro completo (`runSync`). */
  run: () => Promise<SyncOutcome>;
  status: () => Promise<OutboxStatus>;
  /** Account eliminato altrove: cancella i dati dal telefono ed esce mostrando `message`. */
  onGone: (message: string) => Promise<void>;
  onChange: (state: SyncState) => void;
}

export interface SyncScheduler {
  readonly state: SyncState;
  /** Primo giro e controllo della coda; l'app è in primo piano. */
  start(): void;
  setForeground(active: boolean): void;
  /** Una scrittura locale: un giro parte 10 s dopo l'ultima. */
  notifyWrite(): void;
  /** Un giro adesso, o quello già in corso. */
  syncNow(): Promise<SyncOutcome>;
  /** Il consenso è di nuovo attivo: dopo un `consent` si riparte. */
  consentActive(): void;
  /** La sessione è cambiata (token rinnovato): dopo un `unauthorized` si riparte. */
  sessionRefreshed(): void;
  /**
   * Esegue `task` senza giri in corso né in partenza: aspetta quello in volo, perché alcune
   * sue scritture arrivano dopo l'ultimo controllo della sessione. Per la pulizia dei dati.
   */
  exclusive<T>(task: () => Promise<T>): Promise<T>;
  dispose(): void;
}

export const WRITE_DELAY_MS = 10_000;
export const POLL_MS = 10_000;
export const ACCOUNT_GONE_MESSAGE = 'Il tuo account è stato eliminato';

const BACKOFF_MS = [30_000, 120_000, 600_000, 1_800_000] as const;

/** L'attesa prima del prossimo tentativo dopo `failures` errori di fila. */
export function nextDelayMs(failures: number): number {
  const index = Math.min(Math.max(failures, 1), BACKOFF_MS.length) - 1;
  return BACKOFF_MS[index]!;
}

const failed = (reason: SyncFailure): SyncOutcome => ({ kind: 'failed', reason });

type Halt = 'gone' | 'consent' | 'session' | 'disposed';

export function createSyncScheduler(deps: SchedulerDeps): SyncScheduler {
  let state: SyncState = {
    phase: 'idle',
    lastSuccessAt: null,
    pending: 0,
    rejected: 0,
    lastFailure: null,
  };
  let halt: Halt | null = null;
  let foreground = true;
  let failures = 0;
  let current: Promise<SyncOutcome> | null = null;
  let locks = 0;
  let exclusiveQueue: Promise<void> = Promise.resolve();
  let mark: string | null = null;
  let writeTimer: ReturnType<typeof setTimeout> | null = null;
  let retryTimer: ReturnType<typeof setTimeout> | null = null;
  let pollTimer: ReturnType<typeof setInterval> | null = null;

  /** Aggiorna lo stato e lo segnala, solo se qualcosa è cambiato davvero. */
  const set = (patch: Partial<SyncState>) => {
    if (halt === 'disposed') return;
    const changed = (Object.keys(patch) as (keyof SyncState)[]).some(
      (key) => patch[key] !== state[key],
    );
    if (!changed) return;
    state = { ...state, ...patch };
    deps.onChange(state);
  };

  const clearTimers = () => {
    if (writeTimer) clearTimeout(writeTimer);
    if (retryTimer) clearTimeout(retryTimer);
    writeTimer = null;
    retryTimer = null;
  };

  const stopPolling = () => {
    if (pollTimer) clearInterval(pollTimer);
    pollTimer = null;
  };

  /** Un giro automatico può partire solo così: niente stop, niente pulizia, niente giro. */
  const canRunAutomatically = () => halt === null && locks === 0 && current === null;

  const refreshStatus = async () => {
    try {
      const status = await deps.status();
      mark = status.mark;
      set({
        pending: status.pending,
        rejected: status.rejected,
        lastSuccessAt: status.lastSuccessAt ?? state.lastSuccessAt,
      });
      return status;
    } catch (error) {
      console.error('Stato della coda non letto', error);
      return null;
    }
  };

  const handle = (outcome: SyncOutcome) => {
    if (outcome.kind === 'ok') {
      failures = 0;
      if (halt === 'consent' || halt === 'session') halt = null;
      set({ lastFailure: null, lastSuccessAt: outcome.at });
      return;
    }
    const { reason } = outcome;
    set({ lastFailure: reason });
    if (reason === 'gone') {
      halt = 'gone';
      clearTimers();
      stopPolling();
      // Se una pulizia è già in corso (uscita o eliminazione dell'account) ci pensa lei.
      if (locks === 0) {
        void deps.onGone(ACCOUNT_GONE_MESSAGE).catch((error: unknown) => {
          console.error('Pulizia dopo un account eliminato non riuscita', error);
        });
      }
    } else if (reason === 'consent') {
      halt = 'consent';
    } else if (reason === 'unauthorized') {
      halt = 'session';
    } else {
      failures += 1;
      armRetry();
    }
  };

  const armRetry = () => {
    if (retryTimer) clearTimeout(retryTimer);
    retryTimer = setTimeout(() => {
      retryTimer = null;
      if (foreground && canRunAutomatically()) void runRound();
    }, nextDelayMs(failures));
  };

  const round = async (): Promise<SyncOutcome> => {
    clearTimers();
    set({ phase: 'running' });
    let outcome: SyncOutcome;
    try {
      outcome = await deps.run();
    } catch (error) {
      console.error('Giro di sincronizzazione non riuscito', error);
      outcome = failed('invalid');
    }
    if (halt === 'disposed') return outcome;
    set({ phase: 'idle' });
    handle(outcome);
    const status = await refreshStatus();
    // Scritture arrivate durante il giro: partono con il prossimo, fra 10 s.
    if (outcome.kind === 'ok' && status !== null && status.pending > 0) armWrite();
    return outcome;
  };

  const runRound = (): Promise<SyncOutcome> => {
    const running = round().finally(() => {
      current = null;
    });
    current = running;
    return running;
  };

  const armWrite = () => {
    if (writeTimer) clearTimeout(writeTimer);
    writeTimer = setTimeout(() => {
      writeTimer = null;
      if (!foreground || halt !== null || locks > 0) return;
      // Un giro è in corso: la scrittura potrebbe essergli sfuggita, si riprova dopo.
      if (current) armWrite();
      else void runRound();
    }, WRITE_DELAY_MS);
  };

  const poll = async () => {
    if (!canRunAutomatically()) return;
    const before = mark;
    const status = await refreshStatus();
    if (status === null || before === null) return;
    if (status.mark !== before && status.pending > 0) scheduler.notifyWrite();
  };

  const startPolling = () => {
    stopPolling();
    pollTimer = setInterval(() => void poll(), POLL_MS);
  };

  const scheduler: SyncScheduler = {
    get state() {
      return state;
    },

    start() {
      if (halt === 'disposed') return;
      startPolling();
      void refreshStatus();
      if (canRunAutomatically()) void runRound();
    },

    setForeground(active) {
      if (halt === 'disposed' || active === foreground) return;
      foreground = active;
      if (!active) {
        clearTimers();
        stopPolling();
        return;
      }
      if (halt === 'gone') return;
      startPolling();
      // Tornare nell'app vale anche dopo un `unauthorized` (la sessione si rinnova lì) e dopo
      // un `consent` (può essere tornato attivo su un altro telefono): un tentativo a ritorno.
      if (halt === 'session' || halt === 'consent') halt = null;
      if (canRunAutomatically()) void runRound();
    },

    notifyWrite() {
      if (halt !== null || locks > 0) return;
      armWrite();
    },

    syncNow() {
      if (halt === 'gone') return Promise.resolve(failed('gone'));
      if (halt === 'disposed' || locks > 0) return Promise.resolve(failed('unauthorized'));
      return current ?? runRound();
    },

    consentActive() {
      if (halt !== 'consent') return;
      halt = null;
      if (canRunAutomatically()) void runRound();
    },

    sessionRefreshed() {
      if (halt !== 'session') return;
      halt = null;
      if (canRunAutomatically()) void runRound();
    },

    async exclusive<T>(task: () => Promise<T>): Promise<T> {
      locks += 1;
      clearTimers();
      const result = exclusiveQueue.then(async () => {
        while (current) await current;
        return task();
      });
      exclusiveQueue = result.then(
        () => undefined,
        () => undefined,
      );
      try {
        return await result;
      } finally {
        locks -= 1;
        // Una pulizia non riuscita lascia l'utente dentro: il tentativo che la pulizia ha
        // bloccato (o tolto) si rimette in fila.
        if (locks === 0 && halt === null && failures > 0 && foreground && !retryTimer) armRetry();
      }
    },

    dispose() {
      halt = 'disposed';
      clearTimers();
      stopPolling();
    },
  };
  return scheduler;
}

/**
 * "Esci e cancella i dati da questo telefono" (spec 6.13): con modifiche in coda prova prima un
 * giro; se la coda resta piena chiede se riprovare o uscire lo stesso (o restare, con
 * "Annulla": offline "Riprova" non basta). Se il giro scopre che l'account non c'è più si
 * esce subito: una seconda pulizia, se lo scheduler ne ha già fatta una, non cambia niente.
 */
export async function signOutProtectingChanges(options: {
  pending: () => Promise<number>;
  syncNow: () => Promise<SyncOutcome>;
  ask: (message: string) => Promise<'retry' | 'leave' | 'stay'>;
  leave: () => Promise<void>;
}): Promise<void> {
  if ((await options.pending()) > 0) {
    for (;;) {
      const outcome = await options.syncNow();
      // Account eliminato: la coda non arriverà mai al server, si esce (spec 6.10).
      if (outcome.kind === 'failed' && outcome.reason === 'gone') break;
      const left = await options.pending();
      if (left === 0) break;
      const answer = await options.ask(unsentChangesMessage(left));
      if (answer === 'stay') return;
      if (answer === 'leave') break;
    }
  }
  await options.leave();
}
