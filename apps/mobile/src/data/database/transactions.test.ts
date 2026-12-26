import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { STUCK_MS, taskQueue } from './transactions';

describe('coda delle transazioni', () => {
  const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
  beforeEach(() => {
    vi.useFakeTimers();
    error.mockClear();
  });
  afterEach(() => void vi.useRealTimers());

  it('un compito che non finisce si scrive nei log, una volta', async () => {
    void taskQueue()(() => new Promise(() => undefined));
    await vi.advanceTimersByTimeAsync(STUCK_MS - 1);
    expect(error).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(STUCK_MS * 2);
    expect(error).toHaveBeenCalledTimes(1);
  });

  it('chi finisce, anche con un errore, non lascia avvisi e non ferma i successivi', async () => {
    const inQueue = taskQueue();
    const done: string[] = [];
    const failed = inQueue(async () => {
      throw new Error('disco pieno');
    });
    const next = inQueue(async () => void done.push('dopo'));
    await expect(failed).rejects.toThrow('disco pieno');
    await next;
    await vi.advanceTimersByTimeAsync(STUCK_MS * 2);
    expect(done).toEqual(['dopo']);
    expect(error).not.toHaveBeenCalled();
  });
});
