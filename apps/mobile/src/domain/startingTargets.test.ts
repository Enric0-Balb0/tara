import { describe, expect, it } from 'vitest';

import { expectedKcal } from './nutrition';
import type { Activity, Goal, Sex } from './profile';
import {
  basalKcal,
  currentTargetText,
  explainStartingTargets,
  type Measures,
  startingTargets,
} from './startingTargets';
import { macroBalance } from './targets';

/** Uomo, 26 anni, 178 cm, 80 kg, 4–5 allenamenti: l'esempio della tavola. */
const MAN: Measures = {
  sex: 'male',
  ageYears: 26,
  heightCm: 178,
  weightKg: 80,
  activity: '4-5',
};
/** Donna, 30 anni, 165 cm, 60 kg, 2–3 allenamenti. */
const WOMAN: Measures = {
  sex: 'female',
  ageYears: 30,
  heightCm: 165,
  weightKg: 60,
  activity: '2-3',
};

describe('basalKcal (Mifflin-St Jeor)', () => {
  it('uomo: 10·80 + 6,25·178 − 5·26 + 5 = 1787,5', () => {
    expect(basalKcal(MAN)).toBe(1787.5);
  });

  it('donna: 10·60 + 6,25·165 − 5·30 − 161 = 1320,25', () => {
    expect(basalKcal(WOMAN)).toBe(1320.25);
  });
});

describe('startingTargets', () => {
  it('mantenimento: 1787,5 × 1,55 = 2770,6, proteine 2 g/kg, grassi 0,9 g/kg, il resto carboidrati', () => {
    // 2770 − 4·160 − 9·72 = 1482 kcal, cioè 370,5 g di carboidrati.
    expect(startingTargets('maintenance', MAN)).toEqual({
      target: { kcal: 2770, protein_g: 160, carbs_g: 371, fat_g: 72 },
      proteinPerKg: 2,
      fatPerKg: 0.9,
      referenceKg: null,
      limit: null,
    });
  });

  it('Cut: il 20% in meno', () => {
    // 2770,625 × 0,8 = 2216,5; (2220 − 1288) / 4 = 233.
    expect(startingTargets('cut', MAN).target).toEqual({
      kcal: 2220,
      protein_g: 160,
      carbs_g: 233,
      fat_g: 72,
    });
  });

  it('Bulk: il 10% in più', () => {
    // 2770,625 × 1,1 = 3047,7; (3050 − 1288) / 4 = 440,5.
    expect(startingTargets('bulk', MAN).target).toEqual({
      kcal: 3050,
      protein_g: 160,
      carbs_g: 441,
      fat_g: 72,
    });
  });

  it.each([
    ['0-1', 1580], // 1320,25 × 1,2 = 1584,3
    ['2-3', 1820], // × 1,375 = 1815,3
    ['4-5', 2050], // × 1,55 = 2046,4
    ['6+', 2280], // × 1,725 = 2277,4
  ] as const)('con %s allenamenti a settimana il mantenimento è %i kcal', (activity, kcal) => {
    expect(startingTargets('maintenance', { ...WOMAN, activity }).target.kcal).toBe(kcal);
  });

  it('il Cut non scende sotto il metabolismo basale, neanche per arrotondamento', () => {
    // 1320,25 × 1,2 × 0,8 = 1267,4: si ferma a 1320,25, che alla decina sopra fa 1330.
    const cut = startingTargets('cut', { ...WOMAN, activity: '0-1' });
    expect(cut.target.kcal).toBe(1330);
    expect(cut.limit).toBe('basal');
  });

  it('sopra un BMI di 30 proteine e grassi si contano sul peso a BMI 30', () => {
    // 120 kg per 180 cm: BMI 37; a BMI 30 sono 97,2 kg. 2130 × 1,2 = 2556.
    const heavy: Measures = {
      sex: 'male',
      ageYears: 40,
      heightCm: 180,
      weightKg: 120,
      activity: '0-1',
    };
    const { target, referenceKg } = startingTargets('maintenance', heavy);
    expect(referenceKg).toBeCloseTo(97.2, 6);
    expect(target).toEqual({ kcal: 2560, protein_g: 194, carbs_g: 250, fat_g: 87 });
  });

  it('con un BMI sotto 18,5 il Cut propone il mantenimento', () => {
    // 48 kg per 170 cm: BMI 16,6. 1256,5 × 1,375 = 1727,7.
    const light: Measures = {
      sex: 'female',
      ageYears: 25,
      heightCm: 170,
      weightKg: 48,
      activity: '2-3',
    };
    const cut = startingTargets('cut', light);
    expect(cut.target).toEqual({ kcal: 1730, protein_g: 96, carbs_g: 240, fat_g: 43 });
    expect(cut.limit).toBe('lowWeight');
    expect(startingTargets('maintenance', light)).toEqual({ ...cut, limit: null });
    // Il Bulk resta quello chiesto.
    expect(startingTargets('bulk', light).target.kcal).toBe(1900);
  });

  it('se proteine e grassi non ci stanno si riducono prima i grassi', () => {
    // BMI 35,7: si conta su 58,8 kg. 920 − 4·117,6 = 449,6 kcal, 49,96 g di grassi (0,85 g/kg).
    const older: Measures = {
      sex: 'female',
      ageYears: 100,
      heightCm: 140,
      weightKg: 70,
      activity: '0-1',
    };
    const cut = startingTargets('cut', older);
    expect(cut.target).toEqual({ kcal: 920, protein_g: 118, carbs_g: 0, fat_g: 50 });
    expect(cut.proteinPerKg).toBe(2);
    expect(cut.fatPerKg).toBeCloseTo(0.85, 2);
  });

  it('poi le proteine, con i grassi fermi a 0,6 g/kg', () => {
    // 43,2 kg, 521 kcal a riposo: grassi 25,9 g, e (530 − 233,3) / 4 = 74,2 g di proteine.
    const small: Measures = {
      sex: 'female',
      ageYears: 100,
      heightCm: 120,
      weightKg: 43.2,
      activity: '0-1',
    };
    const cut = startingTargets('cut', small);
    expect(cut.target).toEqual({ kcal: 530, protein_g: 74, carbs_g: 0, fat_g: 26 });
    expect(cut.fatPerKg).toBeCloseTo(0.6, 6);
    expect(cut.proteinPerKg).toBeCloseTo(1.72, 2);
  });

  it('per tutte le misure ammesse i macro tornano con le calorie e restano nei limiti', () => {
    const sexes: Sex[] = ['male', 'female'];
    const activities: Activity[] = ['0-1', '2-3', '4-5', '6+'];
    const goals: Goal[] = ['cut', 'maintenance', 'bulk'];
    const problems: string[] = [];
    for (const sex of sexes)
      for (const activity of activities)
        for (const goal of goals)
          for (let ageYears = 18; ageYears <= 100; ageYears += 41)
            for (let heightCm = 120; heightCm <= 230; heightCm += 10)
              for (let weightKg = 30; weightKg <= 300; weightKg += 13.5) {
                const measures = { sex, ageYears, heightCm, weightKg, activity };
                const { target, proteinPerKg, fatPerKg } = startingTargets(goal, measures);
                const ok =
                  macroBalance(target)?.ok === true &&
                  Object.values(target).every((value) => Number.isInteger(value) && value >= 0) &&
                  target.kcal >= basalKcal(measures) &&
                  target.kcal % 10 === 0 &&
                  proteinPerKg >= 1.6 - 1e-9 &&
                  proteinPerKg <= 2 &&
                  fatPerKg >= 0.6 - 1e-9 &&
                  fatPerKg <= 0.9;
                if (!ok) problems.push(JSON.stringify({ goal, measures, target }));
              }
    expect(problems).toEqual([]);
  });

  it('lo scarto tra macro e calorie è solo arrotondamento', () => {
    const { kcal, protein_g, carbs_g, fat_g } = startingTargets('maintenance', MAN).target;
    const macros = expectedKcal({ proteinG: protein_g, carbsG: carbs_g, fatG: fat_g });
    expect(Math.abs(macros - kcal)).toBeLessThanOrEqual(2);
  });
});

describe('explainStartingTargets', () => {
  const explain = (goal: Goal, measures: Measures) =>
    explainStartingTargets(goal, measures.activity, startingTargets(goal, measures));

  it('dice la formula, gli allenamenti e i grammi per chilo', () => {
    expect(explain('maintenance', MAN)).toEqual([
      'Formula di Mifflin-St Jeor con 4–5 allenamenti a settimana. Proteine: 2 g per chilo. Grassi: 0,9 g per chilo. Il resto in carboidrati.',
    ]);
  });

  it("dice di quanto si sposta con l'obiettivo", () => {
    expect(explain('cut', MAN)[0]).toContain('a settimana, 20% in meno per il Cut.');
    expect(explain('bulk', { ...MAN, activity: '6+' })[0]).toContain(
      'con 6 o più allenamenti a settimana, 10% in più per il Bulk.',
    );
  });

  it('il Cut fermato al metabolismo basale lo dice, senza promettere il 20%', () => {
    const [formula, note] = explain('cut', { ...WOMAN, activity: '0-1' });
    expect(formula).not.toContain('20%');
    expect(note).toBe('Il Cut si ferma alle calorie che consumi a riposo: non scendo sotto.');
  });

  it('con un peso già basso spiega perché non propone il Cut, in modo neutro', () => {
    const [formula, note] = explain('cut', { ...WOMAN, weightKg: 45 });
    expect(formula).not.toContain('20%');
    expect(note).toBe(
      'Per la tua altezza il peso è già basso: al posto del Cut ti propongo il mantenimento.',
    );
  });

  it('dice il peso su cui conta proteine e grassi, se non è quello scritto', () => {
    const [formula, note] = explain('maintenance', { ...MAN, weightKg: 120 });
    expect(formula).toContain('Proteine: 2 g per chilo. Grassi: 0,9 g per chilo.');
    // 30 × 1,78² = 95,05 kg.
    expect(note).toBe('Proteine e grassi sono contati su 95 kg, in rapporto alla tua altezza.');
  });

  it('i grammi per chilo sono quelli usati davvero', () => {
    const older: Measures = {
      sex: 'female',
      ageYears: 100,
      heightCm: 140,
      weightKg: 70,
      activity: '0-1',
    };
    const [formula] = explain('cut', older);
    expect(formula).toContain('Grassi: 0,85 g per chilo.');
    expect(formula).not.toContain('carboidrati');
  });
});

describe('currentTargetText', () => {
  it('dice il target che la proposta sostituisce', () => {
    expect(currentTargetText({ kcal: 2800, protein_g: 240, carbs_g: 300, fat_g: 70 })).toBe(
      'Adesso: 2800 kcal, 240 g di proteine, 300 g di carboidrati, 70 g di grassi.',
    );
  });

  it('salta i valori non impostati, e senza target non c’è', () => {
    expect(currentTargetText({ kcal: null, protein_g: 162.5, carbs_g: null, fat_g: null })).toBe(
      'Adesso: 162,5 g di proteine.',
    );
    expect(
      currentTargetText({ kcal: null, protein_g: null, carbs_g: null, fat_g: null }),
    ).toBeNull();
  });
});
