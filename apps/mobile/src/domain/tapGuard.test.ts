import { describe, expect, it, vi } from 'vitest';

import { createTapGuard } from './tapGuard';

/** Una promessa da chiudere a mano, per fermarsi a metà di una scrittura o di una rilettura. */
function pause() {
  let end = () => {};
  const promise = new Promise<void>((resolve) => {
    end = resolve;
  });
  return { promise, end };
}

const now = async () => {};

describe('createTapGuard', () => {
  it('non ripete la scrittura finché la giornata non è riletta', async () => {
    const guard = createTapGuard();
    const write = vi.fn(now);
    const reading = pause();
    const first = guard({ keys: ['pranzo'], write, reread: () => reading.promise });
    await vi.waitFor(() => expect(write).toHaveBeenCalledTimes(1));
    // La scrittura è finita, il pulsante è ancora a schermo.
    await guard({ keys: ['pranzo'], write, reread: now });
    await guard({ keys: ['colazione', 'pranzo'], write, reread: now });
    expect(write).toHaveBeenCalledTimes(1);

    reading.end();
    await first;
    await guard({ keys: ['pranzo'], write, reread: now });
    expect(write).toHaveBeenCalledTimes(2);
  });

  it('fa una scrittura alla volta, ma durante la rilettura lascia toccare altro', async () => {
    const guard = createTapGuard();
    const writing = pause();
    const reading = pause();
    const other = vi.fn(now);
    const reread = vi.fn(() => reading.promise);
    const first = guard({ keys: ['riso'], write: () => writing.promise, reread });
    await guard({ keys: ['pollo'], write: other, reread: now });
    expect(other).not.toHaveBeenCalled();

    writing.end();
    await vi.waitFor(() => expect(reread).toHaveBeenCalled());
    await guard({ keys: ['pollo'], write: other, reread: now });
    expect(other).toHaveBeenCalledTimes(1);
    reading.end();
    await first;
  });

  it('un’aggiunta ferma la copia del suo pasto, non un altro alimento', async () => {
    const guard = createTapGuard();
    const write = vi.fn(now);
    const reading = pause();
    const first = guard({ keys: ['ieri:pranzo:albume'], write, reread: () => reading.promise });
    await vi.waitFor(() => expect(write).toHaveBeenCalledTimes(1));
    await Promise.resolve();

    await guard({ keys: ['ieri:pranzo'], write, reread: now });
    await guard({ keys: ['ieri:colazione', 'ieri:pranzo'], write, reread: now });
    await guard({ keys: ['ieri:pranzo:albume'], write, reread: now });
    expect(write).toHaveBeenCalledTimes(1);

    await guard({ keys: ['ieri:pranzo:riso'], write, reread: now });
    await guard({ keys: ['ieri:pranzo2'], write, reread: now });
    expect(write).toHaveBeenCalledTimes(3);
    reading.end();
    await first;
  });

  it('una copia ferma le aggiunte nel suo pasto', async () => {
    const guard = createTapGuard();
    const write = vi.fn(now);
    const reading = pause();
    const first = guard({ keys: ['ieri:pranzo'], write, reread: () => reading.promise });
    await vi.waitFor(() => expect(write).toHaveBeenCalledTimes(1));
    await Promise.resolve();

    await guard({ keys: ['ieri:pranzo:albume'], write, reread: now });
    expect(write).toHaveBeenCalledTimes(1);
    await guard({ keys: ['ieri:cena:albume'], write, reread: now });
    expect(write).toHaveBeenCalledTimes(2);
    reading.end();
    await first;
  });

  it('una rilettura superata non libera ciò che è ancora a schermo', async () => {
    const guard = createTapGuard();
    const write = vi.fn(now);
    const [old, last] = [pause(), pause()];
    const first = guard({ keys: ['riso'], write, reread: () => old.promise });
    await vi.waitFor(() => expect(write).toHaveBeenCalledTimes(1));
    await Promise.resolve();
    const second = guard({ keys: ['pollo'], write, reread: () => last.promise });
    old.end();
    await first;
    await guard({ keys: ['riso'], write, reread: now });
    expect(write).toHaveBeenCalledTimes(2);

    last.end();
    await second;
    await guard({ keys: ['riso'], write, reread: now });
    expect(write).toHaveBeenCalledTimes(3);
  });

  it('si libera anche se scrittura o rilettura falliscono', async () => {
    const guard = createTapGuard();
    const broken = async () => {
      throw new Error('rotto');
    };
    await expect(guard({ keys: ['riso'], write: broken, reread: now })).rejects.toThrow('rotto');
    await expect(guard({ keys: ['riso'], write: now, reread: broken })).rejects.toThrow('rotto');
    const write = vi.fn(now);
    await guard({ keys: ['riso'], write, reread: now });
    expect(write).toHaveBeenCalledTimes(1);
  });
});
