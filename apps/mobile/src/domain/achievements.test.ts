import { describe, expect, it } from 'vitest';

import {
  ACHIEVEMENT_GROUPS,
  type AchievementDates,
  milestoneText,
  noticeLabels,
  nextText,
  reachedDate,
  reachedSummary,
  stepText,
  TOTAL_STEPS,
  TRACKS,
  type TrackKey,
  trackProgress,
} from './achievements';
import { addDays } from './diary';

const days = (count: number, from = '2026-01-01') =>
  Array.from({ length: count }, (_, index) => addDays(from, index));
const none: AchievementDates = {
  diary: [],
  protein: [],
  water: [],
  weight: [],
  recipes: [],
  meals: [],
};

describe('famiglie e soglie (RF-163)', () => {
  it('sono quelle del requisito, in ordine crescente', () => {
    expect(
      Object.fromEntries(Object.entries(TRACKS).map(([key, { steps }]) => [key, steps])),
    ).toEqual({
      diary: [1, 7, 30, 100, 365],
      protein: [5, 25, 100],
      water: [5, 25, 100],
      weight: [1, 10, 50, 200],
      recipes: [1, 5, 20],
      meals: [1, 5],
    });
    expect(TOTAL_STEPS).toBe(20);
  });

  it('ogni famiglia sta in un gruppo solo della schermata', () => {
    const shown = ACHIEVEMENT_GROUPS.flatMap(({ tracks }) => tracks);
    expect([...shown].sort()).toEqual(Object.keys(TRACKS).sort());
  });

  it('nessun testo premia il corpo o il mangiare meno', () => {
    const texts = [
      ...ACHIEVEMENT_GROUPS.flatMap(({ title, note }) => [title, note]),
      ...(Object.keys(TRACKS) as TrackKey[]).flatMap((track) =>
        TRACKS[track].steps.map((step) => milestoneText({ track, step })),
      ),
    ];
    for (const text of texts)
      expect(text).not.toMatch(/\bkg\b|chili|pers[oi]|kcal|calorie|\bmeno\b/i);
  });
});

describe('trackProgress', () => {
  it('dà il prossimo passo e i raggiunti con la data, dal più recente', () => {
    expect(trackProgress('diary', days(37))).toEqual({
      count: 37,
      next: 100,
      reached: [
        { step: 30, date: '2026-01-30' },
        { step: 7, date: '2026-01-07' },
        { step: 1, date: '2026-01-01' },
      ],
    });
  });

  it('alla soglia esatta è raggiunto, uno prima no', () => {
    expect(trackProgress('protein', days(4))).toEqual({ count: 4, next: 5, reached: [] });
    expect(trackProgress('protein', days(5))).toMatchObject({
      next: 25,
      reached: [{ step: 5, date: '2026-01-05' }],
    });
  });

  it('finite le soglie non c’è un prossimo passo', () => {
    expect(trackProgress('meals', days(8))).toMatchObject({ count: 8, next: null });
  });
});

describe('testi', () => {
  it('dice il traguardo per esteso nella riga di Oggi', () => {
    const texts = [
      [{ track: 'diary', step: 1 }, 'Prima giornata registrata'],
      [{ track: 'diary', step: 30 }, '30 giornate registrate'],
      [{ track: 'protein', step: 5 }, '5 giornate con il target di proteine raggiunto'],
      [{ track: 'water', step: 25 }, '25 giornate con il target di acqua raggiunto'],
      [{ track: 'weight', step: 1 }, 'Prima pesata'],
      [{ track: 'weight', step: 10 }, '10 pesate'],
      [{ track: 'recipes', step: 1 }, 'Prima ricetta creata'],
      [{ track: 'recipes', step: 5 }, '5 ricette create'],
      [{ track: 'meals', step: 1 }, 'Primo pasto salvato'],
      [{ track: 'meals', step: 5 }, '5 pasti salvati'],
    ] as const;
    for (const [milestone, text] of texts) expect(milestoneText(milestone)).toBe(text);
  });

  it('la riga di Oggi si legge al singolare o al plurale', () => {
    const first = { track: 'diary', step: 1 } as const;
    expect(noticeLabels([first])).toEqual({
      open: 'Traguardo raggiunto: Prima giornata registrata',
      close: 'Chiudi l’avviso del traguardo',
    });
    expect(noticeLabels([first, { track: 'weight', step: 1 }])).toEqual({
      open: 'Traguardi raggiunti: Prima giornata registrata, Prima pesata',
      close: 'Chiudi l’avviso dei traguardi',
    });
  });

  it('nella schermata basta l’unità, al singolare per uno', () => {
    expect(stepText('diary', 1)).toBe('1 giornata');
    expect(stepText('diary', 365)).toBe('365 giornate');
    expect(stepText('meals', 1)).toBe('1 pasto salvato');
    expect(stepText('weight', 200)).toBe('200 pesate');
  });

  it('il prossimo passo si scrive come gli obiettivi: "37 / 100 giornate"', () => {
    expect(nextText('diary', 37, 100)).toEqual({
      value: '37',
      rest: ' / 100 giornate',
      spoken: 'Prossimo traguardo: 37 di 100 giornate',
    });
    expect(nextText('recipes', 0, 1)).toEqual({
      value: '0',
      rest: ' / 1 ricetta',
      spoken: 'Prossimo traguardo: 0 di 1 ricetta',
    });
  });

  it('la data è corta, con l’anno solo se non è questo', () => {
    expect(reachedDate('2026-11-12', '2026-12-22')).toEqual({
      text: '12 nov',
      spoken: 'raggiunto il 12 novembre',
    });
    expect(reachedDate('2025-08-01', '2026-12-22')).toEqual({
      text: '1 ago 2025',
      spoken: 'raggiunto il 1° agosto 2025',
    });
    // L'8 e l'11 vogliono l'elisione.
    expect(reachedDate('2026-03-08', '2026-12-22').spoken).toBe('raggiunto l’8 marzo');
    expect(reachedDate('2026-03-11', '2026-12-22').spoken).toBe('raggiunto l’11 marzo');
  });

  it('il Profilo dice quanti ne hai raggiunti', () => {
    expect(reachedSummary(none)).toBe('0 di 20 raggiunti');
    expect(reachedSummary({ ...none, diary: days(30), weight: days(1), meals: days(9) })).toBe(
      '6 di 20 raggiunti',
    );
  });
});
