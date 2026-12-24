import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { createEditQueue } from './editQueue';
import { createTapGuard } from './tapGuard';

/** Una promessa da chiudere a mano, per fermarsi a metà di una scrittura o di una rilettura. */
function pause() {
  let end = () => {};
  const promise = new Promise<void>((resolve) => {
    end = resolve;
  });
  return { promise, end };
}

const nothing = async () => {};
const flush = () => vi.advanceTimersByTimeAsync(0);

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

describe('createEditQueue', () => {
  it('scrive in fila, nell’ordine dei tocchi, e rilegge una volta sola alla fine', async () => {
    const queue = createEditQueue();
    const log: string[] = [];
    const first = pause();
    const reread = vi.fn(async () => void log.push('rilettura'));
    const edit = (name: string, wait: Promise<void> = Promise.resolve()) => ({
      write: async () => {
        log.push(`inizio ${name}`);
        await wait;
        log.push(`fine ${name}`);
      },
      failed: vi.fn(),
      reread,
    });
    const done = [queue.add(edit('210', first.promise)), queue.add(edit('220')), queue.add(edit('230'))];
    await flush();
    expect(log).toEqual(['inizio 210']);
    first.end();
    expect(await Promise.all(done)).toEqual([true, true, true]);
    expect(log).toEqual([
      'inizio 210',
      'fine 210',
      'inizio 220',
      'fine 220',
      'inizio 230',
      'fine 230',
      'rilettura',
    ]);
  });

  it('con un’attesa, tocchi ravvicinati fanno rileggere una volta sola', async () => {
    const queue = createEditQueue();
    const reread = vi.fn(nothing);
    const write = vi.fn(nothing);
    const tap = () => void queue.add({ write, failed: vi.fn(), reread, settleMs: 400 });
    tap();
    await vi.advanceTimersByTimeAsync(200);
    // La scrittura non aspetta: aspetta solo la rilettura.
    expect(write).toHaveBeenCalledTimes(1);
    tap();
    await vi.advanceTimersByTimeAsync(390);
    expect(write).toHaveBeenCalledTimes(2);
    expect(reread).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(10);
    expect(reread).toHaveBeenCalledTimes(1);
  });

  it('un’altra modifica non aspetta l’attesa di quella prima', async () => {
    const queue = createEditQueue();
    const reread = vi.fn(nothing);
    void queue.add({ write: nothing, failed: vi.fn(), reread, settleMs: 400 });
    await flush();
    expect(await queue.add({ write: nothing, failed: vi.fn(), reread })).toBe(true);
    expect(reread).toHaveBeenCalledTimes(1);
  });

  it('una scrittura non riuscita ferma quelle dopo, avvisa una volta e rilegge', async () => {
    const queue = createEditQueue();
    const reread = vi.fn(nothing);
    const failed = vi.fn();
    const after = vi.fn(nothing);
    const broken = new Error('disco pieno');
    const results = [
      queue.add({ write: () => Promise.reject(broken), failed, reread, settleMs: 400 }),
      queue.add({ write: after, failed, reread }),
    ];
    await flush();
    expect(await Promise.all(results)).toEqual([false, false]);
    expect(failed).toHaveBeenCalledExactlyOnceWith(broken);
    expect(after).not.toHaveBeenCalled();
    expect(reread).toHaveBeenCalledTimes(1);
    // E poi si può scrivere di nuovo.
    expect(await queue.add({ write: after, failed, reread })).toBe(true);
  });

  it('una modifica arrivata durante la rilettura si scrive subito e fa rileggere di nuovo', async () => {
    const queue = createEditQueue();
    const [old, last] = [pause(), pause()];
    const reread = vi
      .fn(nothing)
      .mockImplementationOnce(() => old.promise)
      .mockImplementationOnce(() => last.promise);
    const write = vi.fn(nothing);
    const done = vi.fn();
    void queue.add({ write: nothing, failed: vi.fn(), reread }).then(done);
    await flush();
    void queue.add({ write, failed: vi.fn(), reread }).then(done);
    await flush();
    // La prima rilettura è ancora in corso: chiudendo l'app adesso la modifica c'è già.
    expect(write).toHaveBeenCalledTimes(1);
    expect(reread).toHaveBeenCalledTimes(2);
    // Quella superata non risponde a nessuno, nemmeno alla prima modifica.
    old.end();
    await flush();
    expect(done).not.toHaveBeenCalled();
    last.end();
    await flush();
    expect(done.mock.calls).toEqual([[true], [true]]);
  });

  it('idle risponde subito a fila ferma, altrimenti dopo l’ultima rilettura', async () => {
    const queue = createEditQueue();
    await queue.idle();
    const reading = pause();
    const idle = vi.fn();
    void queue.add({
      write: nothing,
      failed: vi.fn(),
      reread: () => reading.promise,
      settleMs: 400,
    });
    void queue.idle().then(idle);
    await vi.advanceTimersByTimeAsync(400);
    void queue.idle().then(idle);
    await flush();
    expect(idle).not.toHaveBeenCalled();
    reading.end();
    await flush();
    expect(idle).toHaveBeenCalledTimes(2);
    await queue.idle();
  });

  // Come in Oggi: "Copia da ieri", poi "+" su una voce mentre si rilegge.
  it('con il doppio tocco: la copia resta ferma finché la sua lettura non è a schermo', async () => {
    const queue = createEditQueue();
    const guard = createTapGuard();
    const reads: ReturnType<typeof pause>[] = [];
    let copied = 0;
    let shown = 0;
    const load = async () => {
      const valid = queue.reading();
      const reading = pause();
      reads.push(reading);
      const found = copied;
      await reading.promise;
      if (valid()) shown = found;
    };
    const copy = () =>
      guard({
        keys: ['oggi:cena'],
        write: async () => void (copied += 1),
        reread: async () => {
          await load();
          await queue.idle();
        },
      });
    void copy();
    await flush();
    void queue.add({ write: nothing, failed: vi.fn(), reread: load, settleMs: 400 });
    await flush();
    reads[0]!.end();
    await flush();
    // Scartata: il pulsante è ancora a schermo e non deve valere.
    expect(shown).toBe(0);
    await copy();
    expect(copied).toBe(1);
    await vi.advanceTimersByTimeAsync(400);
    await copy();
    expect(copied).toBe(1);
    reads[1]!.end();
    await flush();
    expect(shown).toBe(1);
    void copy();
    await flush();
    expect(copied).toBe(2);
  });
});

describe('una lettura iniziata prima di una modifica', () => {
  const edit = (write: () => Promise<void> = nothing) => ({
    write,
    failed: vi.fn(),
    reread: nothing,
  });

  it('non vale: riporterebbe i valori di prima', async () => {
    const queue = createEditQueue();
    const valid = queue.reading();
    expect(valid()).toBe(true);
    await queue.add(edit());
    expect(valid()).toBe(false);
    expect(queue.reading()()).toBe(true);
  });

  it('non vale nemmeno se inizia o finisce mentre si scrive', async () => {
    const queue = createEditQueue();
    const writing = pause();
    const done = queue.add(edit(() => writing.promise));
    await flush();
    const during = queue.reading();
    expect(during()).toBe(false);
    writing.end();
    await done;
    expect(during()).toBe(false);
  });

  it('vale durante l’attesa: ciò che è scritto è già nel database', async () => {
    const queue = createEditQueue();
    void queue.add({ ...edit(), settleMs: 400 });
    await flush();
    expect(queue.reading()()).toBe(true);
  });
});
