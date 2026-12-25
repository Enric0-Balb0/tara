import { describe, expect, it } from 'vitest';

import { createSettle, STEP_SETTLE_MS, stepSettled } from './stepGuard';

describe('stepSettled', () => {
  it('il secondo tocco di un doppio tocco non vale per la schermata nuova', () => {
    expect(stepSettled(1000, 1000)).toBe(false);
    expect(stepSettled(1000, 1300)).toBe(false);
    expect(stepSettled(1000, 1000 + STEP_SETTLE_MS)).toBe(true);
  });

  it('è più corto del tempo che serve a leggere la schermata', () => {
    expect(STEP_SETTLE_MS).toBeLessThanOrEqual(500);
  });

  it('prima di ogni cambio di schermata i tocchi valgono', () => {
    expect(stepSettled(null, 0)).toBe(true);
  });

  it('un orologio spostato indietro non blocca il pulsante', () => {
    expect(stepSettled(5000, 1000)).toBe(true);
  });
});

describe('createSettle', () => {
  it('ignora i tocchi subito dopo il cambio, poi li accetta', () => {
    let now = 1000;
    const button = createSettle(() => now);
    expect(button.settled()).toBe(true);
    button.changed();
    now += STEP_SETTLE_MS - 1;
    expect(button.settled()).toBe(false);
    now += 1;
    expect(button.settled()).toBe(true);
  });
});
