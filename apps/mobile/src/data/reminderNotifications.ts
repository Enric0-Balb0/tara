/**
 * Tiene le notifiche di Android uguali ai promemoria (RF-150, RNF-11): a ogni apertura, modifica e
 * sincronizzazione rilegge le dosi e cambia solo ciò che serve. Le regole stanno in
 * `src/domain/reminderNotices.ts`; Android arriva come dipendenza (`notificationPorts.ts`).
 *
 * Ciò che si è programmato resta in `sync_state`, solo su questo telefono: Android non dice quali
 * notifiche ha già consegnato.
 */

import { parseNotices, reminderChanges, type ReminderNotice } from '@/domain/reminderNotices';

import type { SqlDatabase } from './database/sql';
import { activeReminders } from './remindersStore';

export interface NotificationPorts {
  /** Se le notifiche sono permesse, e se possono arrivare all'ora esatta. */
  access(): Promise<{ granted: boolean; exact: boolean }>;
  /** Gli id ancora da consegnare, anche in ritardo. */
  waiting(): Promise<string[]>;
  /** Gli id sullo schermo. */
  shown(): Promise<string[]>;
  /** Con un id già in programma lo sostituisce; con un istante già passato consegna subito. */
  schedule(notice: ReminderNotice): Promise<void>;
  /** Toglie una notifica, in programma o sullo schermo. */
  remove(id: string): Promise<void>;
  /** Toglie tutto, in programma e sullo schermo. */
  clear(): Promise<void>;
}

const PLANNED = 'reminders_planned:';

/**
 * Allinea Android alle dosi di adesso. Senza utente, consenso, interruttore o permesso toglie
 * tutto. `rearm` è il primo giro dopo l'avvio, un errore o una pulizia: non si fida di ciò che
 * risulta programmato.
 */
export async function refreshReminders(
  db: SqlDatabase,
  userId: string | null,
  ports: NotificationPorts,
  now: Date,
  rearm: boolean,
): Promise<void> {
  const active = userId === null ? null : await activeReminders(db, userId, now);
  const access = active && (await ports.access());
  if (userId === null || !active || !access?.granted) {
    const left = await db.getFirstAsync(
      'SELECT 1 FROM sync_state WHERE substr(key, 1, length(?)) = ?',
      PLANNED,
      PLANNED,
    );
    if (left === null && !rearm) return;
    await ports.clear();
    // Dopo una pulizia non c'è più niente, e scrivere sarebbe rifiutato (`writeGate.ts`).
    if (left !== null) {
      await db.runAsync(
        'DELETE FROM sync_state WHERE substr(key, 1, length(?)) = ?',
        PLANNED,
        PLANNED,
      );
    }
    return;
  }

  const row = await db.getFirstAsync<{ value: string }>(
    'SELECT value FROM sync_state WHERE key = ?',
    PLANNED + userId,
  );
  const [waiting, shown] = await Promise.all([ports.waiting(), ports.shown()]);
  const { schedule, remove, planned } = reminderChanges({
    ...active,
    now,
    exact: access.exact,
    known: parseNotices(row?.value ?? null),
    waiting,
    shown,
    rearm,
  });
  for (const id of remove) await ports.remove(id);
  for (const notice of schedule) await ports.schedule(notice);
  const value = JSON.stringify(planned);
  if (value === row?.value) return;
  await db.runAsync(
    `INSERT INTO sync_state (key, value)
     SELECT ?, ? WHERE EXISTS (SELECT 1 FROM consent_record WHERE user_id = ?)
     ON CONFLICT (key) DO UPDATE SET value = excluded.value`,
    PLANNED + userId,
    value,
    userId,
  );
}

/** Quanto si aspetta la pulizia: oltre vale come fallita, così «Esci» non resta in attesa. */
export const CLEAR_LIMIT_MS = 10_000;

/** Quanto si aspetta dopo l'ultima scrittura: un gesto ne fa spesso più d'una. */
export const WRITE_WAIT_MS = 1_000;

export interface ReminderRunner {
  /** Ricalcola adesso; durante un ricalcolo ne mette in coda uno solo. Non fallisce mai. */
  run(): Promise<void>;
  /** Qualcosa è stato scritto nel database: ricalcola fra poco. */
  written(): void;
  /** L'app esce dal primo piano: ciò che aspettava parte subito. */
  leaving(): void;
  /**
   * Toglie tutto, dopo il ricalcolo in corso; se non riesce, o non finisce entro
   * `CLEAR_LIMIT_MS`, lo dice a chi chiama.
   */
  clear(): Promise<void>;
}

/** Un ricalcolo alla volta: due insieme lascerebbero notifiche che nessuno ricorda. */
export function createReminderRunner(deps: {
  refresh: (rearm: boolean) => Promise<void>;
  clear: () => Promise<void>;
}): ReminderRunner {
  /** All'avvio, dopo un errore e dopo una pulizia: Android può non avere ciò che risulta qui. */
  let rearm = true;
  let queue: Promise<void> = Promise.resolve();
  /** In coda e non ancora partito: chi chiede adesso si accontenta di quello. */
  let next: Promise<void> | null = null;
  let timer: ReturnType<typeof setTimeout> | null = null;

  const run = () => {
    if (timer) clearTimeout(timer);
    timer = null;
    next ??= queue = queue.then(async () => {
      next = null;
      try {
        await deps.refresh(rearm);
        rearm = false;
      } catch (error) {
        rearm = true;
        console.warn('Promemoria non aggiornati', error);
      }
    });
    return next;
  };

  return {
    run,
    written() {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => void run(), WRITE_WAIT_MS);
    },
    leaving() {
      if (timer) void run();
    },
    clear() {
      const cleared = queue.then(() => {
        rearm = true;
        return deps.clear();
      });
      // Anche oltre il tempo massimo resta in coda: se Android poi risponde, si pulisce lo stesso.
      queue = cleared.catch(() => {});
      // Un ricalcolo già in coda viene prima: chi lo chiede da adesso ne vuole uno dopo.
      next = null;
      let limit: ReturnType<typeof setTimeout>;
      const late = new Promise<never>((_, reject) => {
        limit = setTimeout(() => reject(new Error('Android non risponde')), CLEAR_LIMIT_MS);
      });
      return Promise.race([cleared, late]).finally(() => clearTimeout(limit));
    },
  };
}
