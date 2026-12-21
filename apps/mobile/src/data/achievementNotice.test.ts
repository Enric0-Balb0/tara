import { describe, expect, it, vi } from 'vitest';

import type { Milestone } from '@/domain/achievements';

import { createAchievementNotice } from './achievementNotice';

const DIARY: Milestone = { track: 'diary', step: 30 };
const WATER: Milestone = { track: 'water', step: 5 };
const NOW = new Date(2026, 11, 20, 12);
const TOMORROW = new Date(2026, 11, 21, 8);
const DATES = ['2026-12-20'];

function setup(found: Milestone[][] = []) {
  const shown: (readonly Milestone[])[] = [];
  const find = vi.fn(async () => found.shift() ?? []);
  const still = vi.fn(async (milestones: readonly Milestone[]) => [...milestones]);
  const onError = vi.fn();
  const notice = createAchievementNotice({
    find,
    still,
    onChange: (milestones) => shown.push(milestones),
    onError,
  });
  return { notice, find, still, shown, onError };
}

describe('riga dei traguardi in Oggi (RF-163)', () => {
  it('mostra quelli appena raggiunti e resta finché valgono', async () => {
    const { notice, shown, still } = setup([[DIARY]]);
    await notice.check(DATES, NOW, true);
    await notice.check(DATES, NOW, true);
    expect(shown).toEqual([[DIARY]]);
    expect(still).toHaveBeenCalledTimes(1);
  });

  it('un altro traguardo si aggiunge', async () => {
    const { notice, shown } = setup([[DIARY], [WATER]]);
    await notice.check(DATES, NOW, true);
    await notice.check(DATES, NOW, true);
    expect(shown.at(-1)).toEqual([DIARY, WATER]);
  });

  it('sparisce se non vale più, per esempio dopo "Annulla"', async () => {
    const { notice, shown, still } = setup([[DIARY, WATER]]);
    await notice.check(DATES, NOW, true);
    still.mockResolvedValueOnce([DIARY]);
    await notice.check(DATES, NOW, true);
    expect(shown.at(-1)).toEqual([DIARY]);
  });

  it('si chiude a mano e il giorno dopo non c’è più', async () => {
    const { notice, shown } = setup([[DIARY], [WATER]]);
    await notice.check(DATES, NOW, true);
    notice.dismiss();
    expect(shown.at(-1)).toEqual([]);
    await notice.check(DATES, NOW, true);
    await notice.check(DATES, TOMORROW, true);
    expect(shown.at(-1)).toEqual([]);
  });

  it('chiusa mentre si controlla, non ritorna', async () => {
    const { notice, shown, still } = setup([[DIARY, WATER]]);
    await notice.check(DATES, NOW, true);
    still.mockImplementationOnce(async () => {
      notice.dismiss();
      return [DIARY];
    });
    await notice.check(DATES, NOW, true);
    expect(shown.at(-1)).toEqual([]);
  });

  it('con i traguardi spenti controlla lo stesso, ma non mostra niente', async () => {
    const { notice, find, shown } = setup([[DIARY]]);
    await notice.check(DATES, NOW, false);
    await notice.check(DATES, NOW, true);
    expect(find).toHaveBeenCalledTimes(2);
    expect(shown).toEqual([]);
  });

  it('spegnerli toglie la riga', async () => {
    const { notice, shown } = setup([[DIARY]]);
    await notice.check(DATES, NOW, true);
    await notice.check(DATES, NOW, false);
    expect(shown.at(-1)).toEqual([]);
  });

  it('un controllo alla volta, e un errore non ferma il successivo', async () => {
    const { notice, find, shown, onError } = setup([[DIARY]]);
    let release = () => {};
    find.mockImplementationOnce(async () => {
      await new Promise<void>((resolve) => (release = resolve));
      throw new Error('disco pieno');
    });
    const first = notice.check(DATES, NOW, true);
    const second = notice.check(DATES, NOW, true);
    await Promise.resolve();
    expect(find).toHaveBeenCalledTimes(1);
    release();
    await Promise.all([first, second]);
    expect(onError).toHaveBeenCalledTimes(1);
    expect(shown).toEqual([[DIARY]]);
  });
});
