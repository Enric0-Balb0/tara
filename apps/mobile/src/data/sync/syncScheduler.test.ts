import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { SyncFailure } from './syncApi';
import type { SyncOutcome } from './syncEngine';
import {
  ACCOUNT_GONE_MESSAGE,
  createSyncScheduler,
  nextDelayMs,
  type OutboxStatus,
  signOutProtectingChanges,
  type SyncState,
} from './syncScheduler';

const AT = '2026-12-17T10:42:00.000Z';
const OK: SyncOutcome = { kind: 'ok', at: AT, pending: 0, rejected: 0 };
const failed = (reason: SyncFailure): SyncOutcome => ({ kind: 'failed', reason });

interface Deferred {
  promise: Promise<SyncOutcome>;
  resolve: (outcome: SyncOutcome) => void;
}

function deferred(): Deferred {
  let resolve!: (outcome: SyncOutcome) => void;
  const promise = new Promise<SyncOutcome>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

type Step = SyncOutcome | Deferred | (() => SyncOutcome);

/**
 * Lo scheduler con dipendenze finte: `run` risponde con i passi in coda (poi `fallback`),
 * `status` con lo stato della coda impostato dal test.
 */
function setup(options: { steps?: Step[]; fallback?: SyncOutcome } = {}) {
  const steps = [...(options.steps ?? [])];
  const runs: number[] = [];
  let active = 0;
  let maxActive = 0;
  let status: OutboxStatus = { pending: 0, rejected: 0, mark: 'm0', lastSuccessAt: null };
  const states: SyncState[] = [];
  const onGone = vi.fn(async (_message: string) => undefined);
  const scheduler = createSyncScheduler({
    run: async () => {
      runs.push(Date.now());
      active += 1;
      maxActive = Math.max(maxActive, active);
      try {
        const step = steps.shift() ?? options.fallback ?? OK;
        if (typeof step === 'function') return step();
        return 'promise' in step ? await step.promise : step;
      } finally {
        active -= 1;
      }
    },
    status: async () => status,
    onGone,
    onChange: (state) => states.push(state),
  });
  return {
    scheduler,
    runs,
    states,
    onGone,
    maxActive: () => maxActive,
    setStatus: (next: Partial<OutboxStatus>) => {
      status = { ...status, ...next };
    },
  };
}

/** Lascia andare le promesse in attesa senza far passare il tempo. */
const flush = () => vi.advanceTimersByTimeAsync(0);

beforeEach(() => {
  vi.useFakeTimers({ now: new Date('2026-12-17T10:00:00.000Z') });
});

afterEach(() => {
  vi.useRealTimers();
});

describe('nextDelayMs', () => {
  it('waits 30 s, 2 min, 10 min and then 30 min', () => {
    expect([1, 2, 3, 4, 5, 20].map(nextDelayMs)).toEqual([
      30_000, 120_000, 600_000, 1_800_000, 1_800_000, 1_800_000,
    ]);
    expect(nextDelayMs(0)).toBe(30_000);
  });
});

describe('createSyncScheduler', () => {
  it('runs on start, on foreground and 10 s after the last write', async () => {
    const { scheduler, runs } = setup();
    scheduler.start();
    await flush();
    expect(runs).toHaveLength(1);

    scheduler.setForeground(false);
    scheduler.setForeground(true);
    await flush();
    expect(runs).toHaveLength(2);
    // Un secondo "primo piano" senza essere usciti non è un ritorno nell'app.
    scheduler.setForeground(true);
    await flush();
    expect(runs).toHaveLength(2);

    scheduler.notifyWrite();
    await vi.advanceTimersByTimeAsync(5_000);
    scheduler.notifyWrite();
    await vi.advanceTimersByTimeAsync(9_999);
    expect(runs).toHaveLength(2);
    await vi.advanceTimersByTimeAsync(1);
    expect(runs).toHaveLength(3);
    scheduler.dispose();
  });

  it('notices a write by polling the outbox every 10 s, only in foreground', async () => {
    const { scheduler, runs, setStatus, states } = setup();
    scheduler.start();
    await flush();
    expect(runs).toHaveLength(1);

    setStatus({ pending: 2, mark: 'm1' });
    await vi.advanceTimersByTimeAsync(10_000);
    expect(states.at(-1)?.pending).toBe(2);
    expect(runs).toHaveLength(1);
    setStatus({ pending: 0, mark: 'm2' });
    await vi.advanceTimersByTimeAsync(10_000);
    expect(runs).toHaveLength(2);

    // Coda ferma: nessun giro in più.
    await vi.advanceTimersByTimeAsync(60_000);
    expect(runs).toHaveLength(2);

    scheduler.setForeground(false);
    setStatus({ pending: 1, mark: 'm3' });
    await vi.advanceTimersByTimeAsync(60_000);
    expect(runs).toHaveLength(2);
    scheduler.dispose();
  });

  it('runs again 10 s after a good round that left changes in the queue', async () => {
    const { scheduler, runs, setStatus } = setup({
      steps: [() => (setStatus({ pending: 1, mark: 'm1' }), OK)],
    });
    scheduler.start();
    await flush();
    setStatus({ pending: 0 });
    await vi.advanceTimersByTimeAsync(10_000);
    expect(runs).toHaveLength(2);
    scheduler.dispose();
  });

  it('never runs two rounds at once', async () => {
    const first = deferred();
    const { scheduler, runs, maxActive } = setup({ steps: [first] });
    scheduler.start();
    await flush();
    expect(scheduler.state.phase).toBe('running');

    const manual = scheduler.syncNow();
    scheduler.setForeground(false);
    scheduler.setForeground(true);
    scheduler.notifyWrite();
    await vi.advanceTimersByTimeAsync(30_000);
    expect(runs).toHaveLength(1);

    first.resolve(OK);
    expect(await manual).toEqual(OK);
    expect(scheduler.state.phase).toBe('idle');
    // La scrittura arrivata durante il giro parte con un giro suo, dopo.
    await vi.advanceTimersByTimeAsync(10_000);
    expect(runs).toHaveLength(2);
    expect(maxActive()).toBe(1);
    scheduler.dispose();
  });

  it('waits for the round in flight before a wipe and starts none meanwhile', async () => {
    const first = deferred();
    const { scheduler, runs } = setup({ steps: [first] });
    scheduler.start();
    await flush();

    const order: string[] = [];
    const wipe = scheduler.exclusive(async () => {
      order.push('wipe');
      return 'done';
    });
    await flush();
    expect(order).toEqual([]);
    scheduler.notifyWrite();
    scheduler.setForeground(false);
    scheduler.setForeground(true);
    expect(await scheduler.syncNow()).toEqual(failed('unauthorized'));

    first.resolve(OK);
    expect(await wipe).toBe('done');
    expect(order).toEqual(['wipe']);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(runs).toHaveLength(1);
    scheduler.dispose();
  });

  it('runs one wipe at a time', async () => {
    const { scheduler } = setup();
    const order: string[] = [];
    let release!: () => void;
    const first = scheduler.exclusive(
      () =>
        new Promise<void>((done) => {
          order.push('first');
          release = done;
        }),
    );
    const second = scheduler.exclusive(async () => {
      order.push('second');
    });
    await flush();
    expect(order).toEqual(['first']);
    release();
    await Promise.all([first, second]);
    expect(order).toEqual(['first', 'second']);
  });

  it('backs off 30 s, 2 min, 10 min, then every 30 min, only in foreground', async () => {
    const { scheduler, runs } = setup({ fallback: failed('offline') });
    const start = Date.now();
    scheduler.start();
    await flush();
    for (const delay of [30_000, 120_000, 600_000, 1_800_000, 1_800_000]) {
      const before = runs.length;
      await vi.advanceTimersByTimeAsync(delay - 1);
      expect(runs).toHaveLength(before);
      await vi.advanceTimersByTimeAsync(1);
      expect(runs).toHaveLength(before + 1);
    }
    expect(runs.map((at) => (at - start) / 1000)).toEqual([0, 30, 150, 750, 2550, 4350]);
    expect(scheduler.state.lastFailure).toBe('offline');

    scheduler.setForeground(false);
    await vi.advanceTimersByTimeAsync(3 * 3_600_000);
    expect(runs).toHaveLength(6);
    scheduler.setForeground(true);
    await flush();
    expect(runs).toHaveLength(7);
    scheduler.dispose();
  });

  it('starts the back-off again after a good round', async () => {
    const { scheduler, runs } = setup({
      steps: [failed('server'), failed('server'), OK, failed('server')],
    });
    scheduler.start();
    await vi.advanceTimersByTimeAsync(30_000 + 120_000);
    expect(runs).toHaveLength(3);
    expect(scheduler.state).toMatchObject({ lastFailure: null, lastSuccessAt: AT });
    scheduler.notifyWrite();
    await vi.advanceTimersByTimeAsync(10_000);
    expect(runs).toHaveLength(4);
    await vi.advanceTimersByTimeAsync(30_000);
    expect(runs).toHaveLength(5);
    scheduler.dispose();
  });

  it('treats a round that throws as a failure and backs off', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const { scheduler, runs } = setup({
      steps: [
        () => {
          throw new Error('disk');
        },
      ],
    });
    scheduler.start();
    await flush();
    expect(scheduler.state.lastFailure).toBe('invalid');
    expect(error).toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(30_000);
    expect(runs).toHaveLength(2);
    scheduler.dispose();
  });

  it('on gone it wipes local data and signs out with the deleted-account message', async () => {
    const { scheduler, runs, onGone } = setup({ steps: [failed('gone')] });
    scheduler.start();
    await flush();

    expect(ACCOUNT_GONE_MESSAGE).toBe('Il tuo account è stato eliminato');
    expect(onGone).toHaveBeenCalledTimes(1);
    expect(onGone).toHaveBeenCalledWith(ACCOUNT_GONE_MESSAGE);
    expect(scheduler.state.lastFailure).toBe('gone');

    scheduler.setForeground(false);
    scheduler.setForeground(true);
    scheduler.notifyWrite();
    expect(await scheduler.syncNow()).toEqual(failed('gone'));
    await vi.advanceTimersByTimeAsync(3_600_000);
    expect(runs).toHaveLength(1);
  });

  it('lets the wipe in progress handle a gone that arrives meanwhile', async () => {
    const first = deferred();
    const { scheduler, onGone } = setup({ steps: [first] });
    scheduler.start();
    await flush();
    const wipe = scheduler.exclusive(async () => undefined);
    first.resolve(failed('gone'));
    await wipe;
    expect(onGone).not.toHaveBeenCalled();
  });

  it('on consent it stops until consent is active again', async () => {
    const { scheduler, runs } = setup({ steps: [failed('consent')] });
    scheduler.start();
    await flush();
    expect(scheduler.state.lastFailure).toBe('consent');

    scheduler.notifyWrite();
    await vi.advanceTimersByTimeAsync(3_600_000);
    expect(runs).toHaveLength(1);

    scheduler.consentActive();
    await flush();
    expect(runs).toHaveLength(2);
    expect(scheduler.state.lastFailure).toBeNull();
    scheduler.notifyWrite();
    await vi.advanceTimersByTimeAsync(10_000);
    expect(runs).toHaveLength(3);
    scheduler.dispose();
  });

  it('wipes at once after a consent stop, with no other round', async () => {
    // "Elimina l'account" senza consenso: la revoca ancora da inviare non ferma la pulizia.
    const { scheduler, runs, setStatus } = setup({ steps: [failed('consent')] });
    setStatus({ pending: 1 });
    scheduler.start();
    await flush();
    expect(scheduler.state).toMatchObject({ lastFailure: 'consent', pending: 1 });
    const wipe = vi.fn(async () => 'done');
    expect(await scheduler.exclusive(wipe)).toBe('done');
    expect(wipe).toHaveBeenCalledOnce();
    await vi.advanceTimersByTimeAsync(3_600_000);
    expect(runs).toHaveLength(1);
    scheduler.dispose();
  });

  it('tries once more on every return to foreground after a consent stop', async () => {
    // Il consenso può tornare dato su un altro telefono: un 403 per ritorno nell'app.
    const { scheduler, runs } = setup({ steps: [failed('consent'), failed('consent')] });
    scheduler.start();
    await flush();
    scheduler.setForeground(false);
    scheduler.setForeground(true);
    await flush();
    expect(runs).toHaveLength(2);
    await vi.advanceTimersByTimeAsync(3_600_000);
    expect(runs).toHaveLength(2);
    scheduler.setForeground(false);
    scheduler.setForeground(true);
    await flush();
    expect(runs).toHaveLength(3);
    expect(scheduler.state.lastFailure).toBeNull();
    scheduler.dispose();
  });

  it('re-arms the retry after a wipe that blocked it and then failed', async () => {
    const first = deferred();
    const { scheduler, runs } = setup({ steps: [first] });
    scheduler.start();
    await flush();
    const wipe = scheduler.exclusive(async () => {
      // La pulizia dura più del primo tentativo.
      await new Promise((done) => setTimeout(done, 60_000));
      throw new Error('wipe');
    });
    first.resolve(failed('offline'));
    const settled = expect(wipe).rejects.toThrow('wipe');
    await vi.advanceTimersByTimeAsync(60_000);
    await settled;
    expect(runs).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(30_000);
    expect(runs).toHaveLength(2);
    scheduler.dispose();
  });

  it('does not report a state when the 10 s check finds nothing new', async () => {
    const { scheduler, states, setStatus } = setup();
    scheduler.start();
    await flush();
    const seen = states.length;
    await vi.advanceTimersByTimeAsync(60_000);
    expect(states).toHaveLength(seen);
    setStatus({ rejected: 1 });
    await vi.advanceTimersByTimeAsync(10_000);
    expect(states).toHaveLength(seen + 1);
    expect(scheduler.state.rejected).toBe(1);
    scheduler.dispose();
  });

  it('ignores consent news while it is not stopped for consent', async () => {
    const { scheduler, runs } = setup();
    scheduler.start();
    await flush();
    scheduler.consentActive();
    scheduler.sessionRefreshed();
    await flush();
    expect(runs).toHaveLength(1);
    scheduler.dispose();
  });

  it('on unauthorized it waits for the session instead of backing off', async () => {
    const { scheduler, runs } = setup({ steps: [failed('unauthorized'), failed('unauthorized')] });
    scheduler.start();
    await flush();
    scheduler.notifyWrite();
    await vi.advanceTimersByTimeAsync(3_600_000);
    expect(runs).toHaveLength(1);

    scheduler.sessionRefreshed();
    await flush();
    expect(runs).toHaveLength(2);
    // Tornare nell'app rinnova la sessione: il giro si riprova.
    scheduler.setForeground(false);
    scheduler.setForeground(true);
    await flush();
    expect(runs).toHaveLength(3);
    expect(scheduler.state.lastFailure).toBeNull();
    scheduler.dispose();
  });

  it('reads the queue counts at start and after every round', async () => {
    const { scheduler, setStatus } = setup({
      steps: [() => (setStatus({ pending: 0, rejected: 1, lastSuccessAt: AT }), OK)],
    });
    setStatus({ pending: 3, rejected: 0, lastSuccessAt: '2026-12-16T09:00:00.000Z' });
    scheduler.start();
    await flush();
    expect(scheduler.state).toEqual({
      phase: 'idle',
      lastSuccessAt: AT,
      pending: 0,
      rejected: 1,
      lastFailure: null,
    });
    scheduler.dispose();
  });

  it('keeps going when the queue cannot be read or the gone cleanup fails', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const { scheduler, onGone } = setup({ steps: [failed('gone')] });
    onGone.mockRejectedValueOnce(new Error('wipe'));
    const broken = createSyncScheduler({
      run: async () => OK,
      status: async () => {
        throw new Error('disk');
      },
      onGone: async () => undefined,
      onChange: () => undefined,
    });
    broken.start();
    scheduler.start();
    await flush();
    expect(broken.state).toMatchObject({ phase: 'idle', lastSuccessAt: AT, lastFailure: null });
    expect(error).toHaveBeenCalledWith('Stato della coda non letto', expect.any(Error));
    expect(error).toHaveBeenCalledWith(
      'Pulizia dopo un account eliminato non riuscita',
      expect.any(Error),
    );
    broken.dispose();
    error.mockRestore();
  });

  it('starts rounds again after a wipe that failed', async () => {
    const { scheduler, runs } = setup();
    scheduler.start();
    await flush();
    await expect(
      scheduler.exclusive(async () => {
        throw new Error('wipe');
      }),
    ).rejects.toThrow('wipe');
    expect(await scheduler.exclusive(async () => 'again')).toBe('again');
    scheduler.notifyWrite();
    await vi.advanceTimersByTimeAsync(10_000);
    expect(runs).toHaveLength(2);
    scheduler.dispose();
  });

  it('does nothing after dispose', async () => {
    const first = deferred();
    const { scheduler, runs, states, onGone } = setup({ steps: [first] });
    scheduler.start();
    await flush();
    scheduler.dispose();
    const seen = states.length;
    first.resolve(failed('gone'));
    await vi.advanceTimersByTimeAsync(3_600_000);
    scheduler.notifyWrite();
    scheduler.setForeground(false);
    scheduler.setForeground(true);
    expect(await scheduler.syncNow()).toEqual(failed('unauthorized'));
    expect(runs).toHaveLength(1);
    expect(states).toHaveLength(seen);
    expect(onGone).not.toHaveBeenCalled();
  });
});

describe('signOutProtectingChanges', () => {
  function flow(pendingAfter: number[], answers: ('retry' | 'leave' | 'stay')[], outcome = OK) {
    const calls: string[] = [];
    const counts = [...pendingAfter];
    const replies = [...answers];
    const promise = signOutProtectingChanges({
      pending: async () => {
        calls.push('pending');
        return counts.shift() ?? 0;
      },
      syncNow: async () => {
        calls.push('sync');
        return outcome;
      },
      ask: async (message) => {
        calls.push(`ask: ${message}`);
        return replies.shift() ?? 'leave';
      },
      leave: async () => {
        calls.push('leave');
      },
    });
    return { promise, calls };
  }

  it('sign-out with wipe and pending changes tries a round first and then asks', async () => {
    const message = 'ask: 3 modifiche non sono ancora sul server. Uscendo ora andranno perse.';
    const { promise, calls } = flow([3, 3, 3], ['retry', 'leave']);
    await promise;
    expect(calls).toEqual([
      'pending',
      'sync',
      'pending',
      message,
      'sync',
      'pending',
      message,
      'leave',
    ]);
  });

  it('stays signed in when the user cancels', async () => {
    const { promise, calls } = flow([2, 2], ['stay']);
    await promise;
    expect(calls).not.toContain('leave');
  });

  it('leaves without asking once the round has sent everything', async () => {
    const { promise, calls } = flow([1, 0], []);
    await promise;
    expect(calls).toEqual(['pending', 'sync', 'pending', 'leave']);
  });

  it('leaves at once when nothing is waiting', async () => {
    const { promise, calls } = flow([0], []);
    await promise;
    expect(calls).toEqual(['pending', 'leave']);
  });

  it('speaks of one change in the singular', async () => {
    const { promise, calls } = flow([1, 1], ['leave']);
    await promise;
    expect(calls).toContain(
      'ask: 1 modifica non è ancora sul server. Uscendo ora andrà persa.',
    );
  });

  it('leaves at once when the round finds the account gone', async () => {
    // L'account non c'è più: la coda non arriverà mai al server (spec 6.10).
    const { promise, calls } = flow([2], [], failed('gone'));
    await promise;
    expect(calls).toEqual(['pending', 'sync', 'leave']);
  });
});
