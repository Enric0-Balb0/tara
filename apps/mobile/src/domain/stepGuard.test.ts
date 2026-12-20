import { describe, expect, it } from 'vitest';

import { STEP_SETTLE_MS, stepSettled } from './stepGuard';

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
