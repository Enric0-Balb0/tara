import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { ReminderNotice } from '@/domain/reminderNotices';

import { grantConsent, revokeConsent } from './account/consentStore';
import { exportPersonalData, wipePersonalData } from './account/privacyStore';
import { initDatabase } from './database/schema';
import type { SqlDatabase } from './database/sql';
import { ensureMealSlots } from './diaryStore';
import { setMealSlotTime } from './mealSlotsStore';
import {
  CLEAR_LIMIT_MS,
  createReminderRunner,
  type NotificationPorts,
  refreshReminders,
  WRITE_WAIT_MS,
} from './reminderNotifications';
import { changeReminderSettings, setSupplementReminders } from './remindersStore';
import { saveSupplement, suspendSupplement, takeAll } from './supplementsStore';
import { openTestDatabase } from './testing/nodeDatabase';
import { markRestored } from './testing/restored';

const USER = '0195f1a2-0000-7000-8000-000000000001';
const TODAY = '2026-12-28';
/** Un'ora del 28 dicembre a Roma. */
const clock = (time: string) => new Date(`${TODAY}T${time}:00+01:00`);
const NINE = clock('09:00');

/** Android, con ciò che è in programma e ciò che è sullo schermo. */
function fakeAndroid() {
  const waiting = new Map<string, ReminderNotice>();
  const shown = new Map<string, ReminderNotice>();
  const access = { granted: true, exact: false };
  const calls: string[] = [];
  /** Quante programmazioni riescono prima dell'errore, e se la pulizia dà errore. */
  const broken = { after: Infinity, clear: false };
  const ports: NotificationPorts = {
    access: async () => ({ ...access }),
    waiting: async () => [...waiting.keys()],
    shown: async () => [...shown.keys()],
    schedule: async (notice) => {
      if (broken.after <= 0) throw new Error('Android non programma');
      broken.after -= 1;
      calls.push(`programma ${notice.id}`);
      waiting.set(notice.id, notice);
    },
    remove: async (id) => {
      calls.push(`togli ${id}`);
      waiting.delete(id);
      shown.delete(id);
    },
    clear: async () => {
      if (broken.clear) throw new Error('Android non pulisce');
      calls.push('svuota');
      waiting.clear();
      shown.clear();
    },
  };
  return {
    ports,
    access,
    broken,
    waiting,
    shown,
    /** Le chiamate dall'ultima lettura. */
    calls: () => calls.splice(0),
    /** Consegna ciò che è scaduto; torna i testi arrivati. */
    deliver(now: Date): string[] {
      const due = [...waiting.values()].filter(({ at }) => at <= now.getTime());
      for (const notice of due) {
        waiting.delete(notice.id);
        shown.set(notice.id, notice);
      }
      return due.map(({ title, body }) => `${title}: ${body}`);
    },
  };
}

let db: SqlDatabase;
let android: ReturnType<typeof fakeAndroid>;

beforeEach(async () => {
  vi.stubEnv('TZ', 'Europe/Rome');
  android = fakeAndroid();
  db = openTestDatabase();
  await initDatabase(db);
  await markRestored(db, USER);
  await grantConsent(db, USER, NINE, null);
  await setSupplementReminders(db, USER, true);
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.useRealTimers();
});

const mealId = async (name: string) =>
  (await ensureMealSlots(db, USER, NINE)).find((slot) => slot.name === name)!.id;
const mealAt = async (name: string, time: string) =>
  setMealSlotTime(db, USER, await mealId(name), time, NINE);

/** Un integratore a quel pasto, ogni giorno. */
const add = async (name: string, meal: string, now = NINE) =>
  saveSupplement(
    db,
    USER,
    {
      id: null,
      name,
      brand: null,
      kind: null,
      note: null,
      labelValues: null,
      dose: 1,
      unit: 'capsule',
      places: [{ moment: 'meal', meal: await mealId(meal) }],
      days: { kind: 'all' },
      start: '2026-12-01',
      end: null,
    },
    TODAY,
    now,
  );

const refresh = (now: Date, rearm = false, userId: string | null = USER) =>
  refreshReminders(db, userId, android.ports, now, rearm);
const remembered = () =>
  db.getAllAsync("SELECT key FROM sync_state WHERE key LIKE 'reminders_planned:%'");

describe('refreshReminders', () => {
  it('programma quattordici giorni, e poi tocca solo ciò che cambia', async () => {
    await mealAt('Colazione', '10:00');
    const omega = await add('Omega 3', 'Colazione');
    await refresh(NINE);
    expect(android.waiting.size).toBe(14);
    android.calls();
    await refresh(NINE);
    expect(android.calls()).toEqual([]);
    await takeAll(db, USER, TODAY, NINE);
    await refresh(NINE);
    expect(android.calls()).toHaveLength(1);
    expect(android.waiting.size).toBe(13);
    await suspendSupplement(db, USER, omega, TODAY, NINE);
    await refresh(NINE);
    expect(android.waiting.size).toBe(0);
  });

  it('i nomi arrivano ad Android solo se scelti, le quantità mai', async () => {
    await add('Omega 3', 'Colazione');
    await refresh(NINE);
    expect(JSON.stringify([...android.waiting.values()])).not.toMatch(/Omega|capsul/);
    await changeReminderSettings(db, USER, { names: true }, NINE);
    await refresh(NINE);
    const [notice] = android.waiting.values();
    expect(notice?.body).toBe('Omega 3');
    expect(JSON.stringify(notice)).not.toMatch(new RegExp(`capsul|${USER}`));
  });

  it('all’avvio rimette le sveglie perse con un arresto forzato', async () => {
    await add('Omega 3', 'Colazione');
    await refresh(NINE);
    const { size } = android.waiting;
    android.calls();
    await refresh(NINE, true);
    expect(android.calls()).toHaveLength(size);
  });

  describe('intorno all’ora di un promemoria', () => {
    beforeEach(async () => {
      await mealAt('Colazione', '10:00');
      await mealAt('Spuntino', '10:10');
      await add('Omega 3', 'Colazione');
    });

    it('acceso fra due orari vicini: quello di fra poco arriva', async () => {
      await add('Zinco', 'Spuntino');
      await refresh(clock('10:05'));
      expect(android.deliver(clock('10:20'))).toEqual(['Integratori · Spuntino: 1 previsto']);
    });

    it('una dose aggiunta dopo che il gruppo è arrivato si ricorda', async () => {
      await refresh(NINE);
      expect(android.deliver(clock('10:01'))).toHaveLength(1);
      await add('Zinco', 'Spuntino', clock('10:05'));
      await refresh(clock('10:05'));
      expect(android.deliver(clock('10:20'))).toEqual(['Integratori · Spuntino: 1 previsto']);
    });

    it('sospesa una delle due già arrivate, l’altra non suona di nuovo', async () => {
      const zinc = await add('Zinco', 'Spuntino');
      await refresh(NINE);
      expect(android.deliver(clock('10:01'))).toEqual([
        'Integratori · Colazione e Spuntino: 2 previsti',
      ]);
      await suspendSupplement(db, USER, zinc, TODAY, clock('10:05'));
      await refresh(clock('10:05'));
      await refresh(clock('10:06'), true);
      expect(android.deliver(clock('10:20'))).toEqual([]);
    });

    it('spostato l’orario dopo l’arrivo, suona a quello nuovo', async () => {
      await refresh(NINE);
      android.deliver(clock('10:01'));
      await mealAt('Colazione', '11:00');
      await refresh(clock('10:05'));
      expect(android.deliver(clock('11:00'))).toEqual(['Integratori · Colazione: 1 previsto']);
    });

    it('aprire Tara non perde una notifica in ritardo, e segnarla la toglie', async () => {
      await refresh(NINE);
      await refresh(clock('10:05'), true);
      await refresh(clock('10:06'));
      expect(android.deliver(clock('10:40'))).toEqual(['Integratori · Colazione: 1 previsto']);
      expect(android.shown.size).toBe(1);
      await takeAll(db, USER, TODAY, clock('10:41'));
      await refresh(clock('10:41'));
      expect(android.shown.size).toBe(0);
    });
  });

  describe('spenti i nomi', () => {
    beforeEach(async () => {
      await mealAt('Colazione', '10:00');
      await add('Litio', 'Colazione');
      await changeReminderSettings(db, USER, { names: true }, NINE);
      await refresh(NINE);
    });
    const namesOff = async (at: string) => {
      await changeReminderSettings(db, USER, { names: false }, clock(at));
      await refresh(clock(at));
    };
    const texts = () =>
      JSON.stringify([...android.waiting.values(), ...android.shown.values()]);

    it('quella in ritardo arriva senza nomi, una volta sola', async () => {
      await namesOff('10:05');
      expect(texts()).not.toContain('Litio');
      expect(android.deliver(clock('10:06'))).toEqual(['Integratori · Colazione: 1 previsto']);
      await refresh(clock('10:07'));
      await refresh(clock('10:08'), true);
      expect(android.deliver(clock('10:40'))).toEqual([]);
      expect(android.shown.size).toBe(1);
    });

    it('quella sullo schermo si toglie, e non torna', async () => {
      android.deliver(clock('10:01'));
      expect(texts()).toContain('Litio');
      await namesOff('10:05');
      expect(android.shown.size).toBe(0);
      expect(texts()).not.toContain('Litio');
      await refresh(clock('10:06'), true);
      expect(android.deliver(clock('10:40'))).toEqual([]);
    });
  });

  describe('quando non si deve ricordare niente toglie tutto', () => {
    beforeEach(async () => {
      await add('Omega 3', 'Colazione');
      await refresh(NINE);
      expect(android.waiting.size).toBeGreaterThan(0);
      const [id, notice] = [...android.waiting][0]!;
      android.shown.set(id, notice);
      android.calls();
    });
    const nothingLeft = async () => {
      expect([android.waiting.size, android.shown.size]).toEqual([0, 0]);
      expect(await remembered()).toEqual([]);
      // Una volta basta: poi ogni altra modifica non disturba Android.
      expect(android.calls()).toEqual(['svuota']);
    };

    it.each([
      ['spenti', () => setSupplementReminders(db, USER, false)],
      ['consenso revocato', () => revokeConsent(db, USER, NINE)],
      ['permesso tolto', async () => void (android.access.granted = false)],
    ])('%s', async (_, change) => {
      await change();
      await refresh(NINE);
      await refresh(NINE);
      await nothingLeft();
    });

    it('nessuno ha fatto l’accesso', async () => {
      await refresh(NINE, false, null);
      await refresh(NINE, false, null);
      await nothingLeft();
    });

    it('all’avvio lo fa sempre, anche se qui non risulta niente', async () => {
      await wipePersonalData(db, USER);
      await refresh(NINE, true, null);
      expect(android.calls()).toEqual(['svuota']);
    });
  });

  it('tornato il permesso si riparte, e ciò che non era mai arrivato non conta come arrivato', async () => {
    await mealAt('Colazione', '10:00');
    await mealAt('Spuntino', '10:10');
    await add('Omega 3', 'Colazione');
    await add('Zinco', 'Spuntino');
    await refresh(NINE);
    android.access.granted = false;
    await refresh(clock('09:30'));
    android.access.granted = true;
    await refresh(clock('10:05'));
    expect(android.deliver(clock('10:20'))).toEqual(['Integratori · Spuntino: 1 previsto']);
  });

  it('ciò che ricorda non è nell’export e finisce con i dati dell’utente', async () => {
    await add('Omega 3', 'Colazione');
    await refresh(NINE);
    expect(await remembered()).toHaveLength(1);
    expect(JSON.stringify(await exportPersonalData(db, USER, NINE))).not.toContain(
      'reminders_planned',
    );
    await wipePersonalData(db, USER);
    expect(await remembered()).toEqual([]);
  });
});

describe('dopo un errore di Android', () => {
  let runner: ReturnType<typeof createReminderRunner>;
  beforeEach(async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    runner = createReminderRunner({
      refresh: (rearm) => refresh(NINE, rearm),
      clear: android.ports.clear,
    });
    await add('Omega 3', 'Colazione');
  });
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('dati cancellati ma notifiche no: le toglie il ricalcolo dopo', async () => {
    await runner.run();
    const { size } = android.waiting;
    expect(size).toBeGreaterThan(0);
    await wipePersonalData(db, USER);
    android.broken.clear = true;
    await expect(runner.clear()).rejects.toThrow('Android non pulisce');
    await runner.run();
    expect(android.waiting.size).toBe(size);
    android.broken.clear = false;
    await runner.run();
    expect(android.waiting.size).toBe(0);
  });

  it.each([
    ['spenti', () => setSupplementReminders(db, USER, false)],
    ['consenso revocato', () => revokeConsent(db, USER, NINE)],
  ])('primo ricalcolo interrotto, poi %s: non resta niente', async (_, change) => {
    await setSupplementReminders(db, USER, false);
    // Il giro dell'avvio, con i promemoria ancora spenti.
    await runner.run();
    await setSupplementReminders(db, USER, true);
    android.broken.after = 5;
    await runner.run();
    expect(android.waiting.size).toBe(5);
    expect(await remembered()).toEqual([]);
    await change();
    await runner.run();
    expect(android.waiting.size).toBe(0);
  });
});

describe('createReminderRunner', () => {
  /** Un ricalcolo che finisce quando lo dice il test. */
  function runner(fails: () => boolean = () => false) {
    const log: string[] = [];
    const release: (() => void)[] = [];
    const created = createReminderRunner({
      refresh: async (rearm) => {
        log.push(rearm ? 'avvio' : 'ricalcolo');
        await new Promise<void>((resolve) => release.push(resolve));
        if (fails()) throw new Error('no');
      },
      clear: async () => void log.push('svuota'),
    });
    return { created, log, next: () => release.shift()?.() };
  }
  const settle = () => vi.advanceTimersByTimeAsync(0);

  beforeEach(() => {
    vi.useFakeTimers();
  });

  it('molte scritture vicine fanno un ricalcolo solo, poco dopo l’ultima', async () => {
    const { created, log } = runner();
    created.written();
    await vi.advanceTimersByTimeAsync(WRITE_WAIT_MS - 1);
    created.written();
    await vi.advanceTimersByTimeAsync(WRITE_WAIT_MS - 1);
    expect(log).toEqual([]);
    await vi.advanceTimersByTimeAsync(1);
    expect(log).toEqual(['avvio']);
  });

  it('uno alla volta; chi chiede mentre uno gira ne ottiene un altro, uno solo', async () => {
    const { created, log, next } = runner();
    void created.run();
    await settle();
    void created.run();
    void created.run();
    await settle();
    expect(log).toEqual(['avvio']);
    next();
    await settle();
    expect(log).toEqual(['avvio', 'ricalcolo']);
    next();
    await settle();
    expect(log).toHaveLength(2);
  });

  it('uscendo dall’app ciò che aspetta parte subito, e senza niente in attesa non fa niente', async () => {
    const { created, log, next } = runner();
    created.leaving();
    await settle();
    expect(log).toEqual([]);
    created.written();
    created.leaving();
    await settle();
    expect(log).toEqual(['avvio']);
    next();
    await vi.advanceTimersByTimeAsync(WRITE_WAIT_MS * 2);
    expect(log).toHaveLength(1);
  });

  it('un ricalcolo fallito si dice nel log e il prossimo rimette ancora tutto', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    let broken = true;
    const { created, log, next } = runner(() => broken);
    const first = created.run();
    await settle();
    next();
    await first;
    expect(warn).toHaveBeenCalledOnce();
    broken = false;
    const second = created.run();
    await settle();
    next();
    await second;
    void created.run();
    await settle();
    expect(log).toEqual(['avvio', 'avvio', 'ricalcolo']);
    warn.mockRestore();
  });

  it('la pulizia aspetta il ricalcolo in corso, così dopo non resta niente; se fallisce lo dice', async () => {
    const { created, log, next } = runner();
    void created.run();
    await settle();
    const cleared = created.clear();
    await settle();
    expect(log).toEqual(['avvio']);
    next();
    await cleared;
    expect(log).toEqual(['avvio', 'svuota']);
    const broken = createReminderRunner({
      refresh: async () => {},
      clear: async () => {
        throw new Error('Android non risponde');
      },
    });
    await expect(broken.clear()).rejects.toThrow('Android non risponde');
    // E la coda non resta ferma.
    await broken.run();
  });

  it('se Android non risponde la pulizia fallisce dopo un tempo massimo', async () => {
    const { created, log, next } = runner();
    void created.run();
    await settle();
    let failed = false;
    created.clear().catch(() => (failed = true));
    await vi.advanceTimersByTimeAsync(CLEAR_LIMIT_MS - 1);
    expect(failed).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(failed).toBe(true);
    // Se poi risponde, la pulizia si fa lo stesso e il ricalcolo dopo rimette tutto.
    void created.run();
    next();
    await settle();
    expect(log).toEqual(['avvio', 'svuota', 'avvio']);
  });

  it('chi entra dopo una pulizia in ritardo si ricalcola dopo di lei, non prima', async () => {
    const { created, log, next } = runner();
    void created.run();
    await settle();
    // Già in coda quando si esce.
    void created.run();
    created.clear().catch(() => {});
    await vi.advanceTimersByTimeAsync(CLEAR_LIMIT_MS);
    void created.run();
    for (let step = 0; step < 3; step += 1) {
      next();
      await settle();
    }
    expect(log).toEqual(['avvio', 'ricalcolo', 'svuota', 'avvio']);
  });

  it('finita la pulizia non resta nessun timer', async () => {
    const { created } = runner();
    await created.clear();
    expect(vi.getTimerCount()).toBe(0);
  });
});
