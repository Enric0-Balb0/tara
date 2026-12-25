import { describe, expect, it } from 'vitest';

import {
  calendarInset,
  columns,
  entryColumns,
  fitColumn,
  goalColumns,
  goals,
  goalsCard,
  radius,
  space,
  targetField,
  targetFieldWidth,
  touch,
  verticalSlop,
} from './layout';
import {
  curves,
  durations,
  INDETERMINATE_STEP_MS,
  PRESS_SCALE,
  ROW_PRESS_DELAY_MS,
  WAIT_WORDS_MS,
} from './motion';

// Valori di docs/design.md: cambiano solo insieme al documento.
describe('layout', () => {
  it('usa la griglia da 4', () => {
    for (const value of Object.values(space)) expect(value % 4).toBe(0);
  });

  it('rispetta le dimensioni minime dei tocchi', () => {
    expect(touch).toEqual({ min: 44, key: 54, primary: 52 });
  });

  it('ha colonne e raggi del documento', () => {
    expect(columns).toEqual({ weight: 56, kcal: 44, macro: 44, gap: 8 });
    expect(radius).toEqual({ label: 4, field: 10, key: 12, button: 14, panel: 16, sheet: 24 });
  });

  it('ha le colonne degli obiettivi sulla griglia da 4', () => {
    expect(goals).toEqual({ label: 92, value: 84, gap: 8 });
    for (const value of Object.values(goals)) expect(value % 4).toBe(0);
  });

  it('ha la densità della tavola nella scheda degli obiettivi', () => {
    expect(goalsCard).toEqual({ rowGap: 10, paddingTop: 12, paddingBottom: 14 });
  });
});

describe('motion', () => {
  it('ha durate brevi, tra 100 e 240 ms', () => {
    expect(durations).toEqual({ press: 100, quick: 160, sheetIn: 240, sheetOut: 200, entry: 200 });
  });

  it('usa le curve standard e di uscita', () => {
    expect(curves.standard).toEqual([0.2, 0, 0, 1]);
    expect(curves.exit).toEqual([0.4, 0, 1, 1]);
    expect(PRESS_SCALE).toBe(0.97);
  });

  it("l'attesa senza durata nota avanza piano, un passo ogni 320 ms", () => {
    expect(INDETERMINATE_STEP_MS).toBe(320);
  });

  it('le righe delle liste aspettano 60 ms prima di abbassarsi', () => {
    expect(ROW_PRESS_DELAY_MS).toBe(60);
  });

  it('le parole di una lettura lunga arrivano dopo mezzo secondo', () => {
    expect(WAIT_WORDS_MS).toBe(500);
  });
});

describe('targetFieldWidth', () => {
  it('cresce con il testo fino al 130%, sulla griglia da 4', () => {
    expect(targetFieldWidth(1)).toBe(targetField);
    expect(targetFieldWidth(1.3)).toBe(116);
    expect(targetFieldWidth(2)).toBe(116);
  });

  it('tre campi stanno in riga su un telefono da 360 dp', () => {
    const inner = 360 - 4 * space.l - 2;
    expect(3 * targetField + 2 * space.m).toBeLessThanOrEqual(inner);
  });
});

describe('calendarInset', () => {
  it('lascia ai sette giorni almeno 44 dp anche a 320', () => {
    for (const width of [320, 360, 390, 412, 800]) {
      expect((width - 2 * calendarInset(width)) / 7).toBeGreaterThanOrEqual(touch.min);
    }
    expect(calendarInset(320)).toBe(6);
    expect(calendarInset(390)).toBe(space.m);
    expect(calendarInset(300)).toBe(0);
  });
});

describe('goalColumns', () => {
  it('alla dimensione normale sono le colonne del documento', () => {
    expect(goalColumns(1)).toEqual({ label: 92, value: 84 });
    expect(goalColumns(0.85)).toEqual({ label: 92, value: 84 });
  });

  it('crescono con il testo fino al 130%, sulla griglia da 4', () => {
    expect(goalColumns(1.15)).toEqual({ label: 108, value: 100 });
    expect(goalColumns(2)).toEqual({ label: 120, value: 112 });
  });
});

describe('fitColumn', () => {
  it('resta quella di base se i valori ci stanno', () => {
    expect(fitColumn(84, [])).toBe(84);
    expect(fitColumn(84, [52.5, 84])).toBe(84);
  });

  it('si allarga al valore più largo, sulla griglia da 4', () => {
    expect(fitColumn(84, [60, 97.3])).toBe(100);
    expect(fitColumn(112, [113])).toBe(116);
  });
});

describe('verticalSlop', () => {
  it('porta a 44 solo in verticale', () => {
    expect(verticalSlop(36)).toEqual({ top: 4, bottom: 4 });
    expect(verticalSlop(18)).toEqual({ top: 13, bottom: 13 });
  });

  it('niente tocco esteso per chi è già alto 44', () => {
    expect(verticalSlop(52)).toEqual({ top: 0, bottom: 0 });
  });
});

describe('entryColumns', () => {
  it('alla dimensione normale sono le colonne del documento', () => {
    expect(entryColumns(1)).toEqual({ weight: 56, kcal: 44, macro: 44, gap: 8 });
    expect(entryColumns(0.85)).toEqual({ weight: 56, kcal: 44, macro: 44, gap: 8 });
  });

  // Misurati sui font: "1250 g" in Archivo SemiExpanded SemiBold 15 è largo 53,5 (69,5 al
  // 130%), "1250" e "125,5" in Archivo Regular 15 sono larghi 34,1 e 38,2 (44,3 e 49,7).
  it('a 1,3 contengono "1250 g", "1250" e "125,5" senza tagliarli', () => {
    const grown = entryColumns(1.3);
    expect(grown).toEqual({ weight: 76, kcal: 60, macro: 60, gap: 8 });
    expect(grown.weight).toBeGreaterThanOrEqual(69.5);
    expect(grown.kcal).toBeGreaterThanOrEqual(44.3);
    expect(grown.macro).toBeGreaterThanOrEqual(49.7);
  });

  it('oltre il 130% non crescono più, come il testo', () => {
    expect(entryColumns(2)).toEqual(entryColumns(1.3));
  });
});
