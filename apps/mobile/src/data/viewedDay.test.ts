import { describe, expect, it } from 'vitest';

import { getViewedDay, setViewedDay } from './viewedDay';

describe('viewedDay: il giorno in vista in Oggi', () => {
  it('vale l’ultimo scritto, e niente quando Oggi si chiude', () => {
    expect(getViewedDay()).toBeNull();
    setViewedDay({ date: '2026-12-23', today: '2026-12-23' });
    setViewedDay({ date: '2026-12-22', today: '2026-12-23' });
    expect(getViewedDay()).toEqual({ date: '2026-12-22', today: '2026-12-23' });
    setViewedDay(null);
    expect(getViewedDay()).toBeNull();
  });
});
