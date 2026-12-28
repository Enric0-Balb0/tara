import { describe, expect, it, vi } from 'vitest';

import type { LookupResult } from './productLookup';
import { createProductRetry, type RetryState } from './productRetry';

const PRODUCT = {
  barcode: '3017620422003',
  name: 'Nutella',
  brand: 'Ferrero',
  baseUnit: 'g' as const,
  servingG: 15,
  values: { energy_kcal: 539 },
  missingMacros: [],
};

/** Una ricerca che risponde quando lo dice il test. */
function setup() {
  const answers: ((result: LookupResult) => void)[] = [];
  const signals: AbortSignal[] = [];
  const states: RetryState[] = [];
  const onFound = vi.fn();
  const retry = createProductRetry('unavailable', {
    find: (signal) => {
      signals.push(signal);
      return new Promise((resolve) => answers.push(resolve));
    },
    onState: (state) => states.push(state),
    onFound,
  });
  return { retry, answers, signals, states, onFound };
}

describe('createProductRetry (RF-10)', () => {
  it('cerca, e consegna il prodotto trovato', async () => {
    const { retry, answers, states, onFound } = setup();
    const running = retry.start();
    expect(states).toEqual(['searching']);
    answers[0]!({ kind: 'found', product: PRODUCT });
    await running;
    expect(states).toEqual(['searching', 'found']);
    expect(onFound).toHaveBeenCalledExactlyOnceWith(PRODUCT);
  });

  it('se non riesce ancora si può ripetere, quante volte si vuole', async () => {
    const { retry, answers, states, onFound } = setup();
    for (const [index, kind] of (['unavailable', 'unauthorized', 'not_found'] as const).entries()) {
      const running = retry.start();
      answers[index]!({ kind });
      await running;
      expect(states.at(-1)).toBe(kind);
    }
    expect(onFound).not.toHaveBeenCalled();
  });

  it('un prodotto che al form non serve vale come non trovato', async () => {
    const states: RetryState[] = [];
    const onFound = vi.fn();
    const retry = createProductRetry('unavailable', {
      find: () => Promise.resolve({ kind: 'found', product: { ...PRODUCT, name: null } }),
      accepts: (product) => product.name !== null,
      onState: (state) => states.push(state),
      onFound,
    });
    await retry.start();
    expect(states).toEqual(['searching', 'not_found']);
    expect(onFound).not.toHaveBeenCalled();
  });

  it('due tocchi fanno una ricerca sola', async () => {
    const { retry, answers, states } = setup();
    const running = retry.start();
    await retry.start();
    expect(answers).toHaveLength(1);
    answers[0]!({ kind: 'unavailable' });
    await running;
    expect(states).toEqual(['searching', 'unavailable']);
  });

  it('fermata, torna com’era e una risposta in ritardo non tocca il form', async () => {
    const { retry, answers, signals, states, onFound } = setup();
    const running = retry.start();
    retry.stop();
    expect(signals[0]!.aborted).toBe(true);
    expect(states).toEqual(['searching', 'unavailable']);
    answers[0]!({ kind: 'found', product: PRODUCT });
    await running;
    expect(states).toHaveLength(2);
    expect(onFound).not.toHaveBeenCalled();
  });

  it('fermarla quando non cerca non cambia niente', () => {
    const { retry, states } = setup();
    retry.stop();
    expect(states).toEqual([]);
  });
});
