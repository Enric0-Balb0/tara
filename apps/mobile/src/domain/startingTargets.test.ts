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

const SMALL_WOMAN: Measures = {
  sex: 'female',
  ageYears: 30,
  heightCm: 160,
  weightKg: 50,
  activity: '0-1',
};
const SMALL_MAN: Measures = {
  sex: 'male',
  ageYears: 60,
  heightCm: 165,
  weightKg: 60,
  activity: '0-1',
};
const OLDER_WOMAN: Measures = {
  sex: 'female',
  ageYears: 65,
  heightCm: 158,
  weightKg: 74,
  activity: '0-1',
};
const OLDER: Measures = {
  sex: 'female',
  ageYears: 100,
  heightCm: 140,
  weightKg: 70,
  activity: '0-1',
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

  describe('minimo di calorie del Cut', () => {
    it('donna: non scende sotto 1200', () => {
      // 1189 × 1,2 × 0,8 = 1141,4; a riposo 1189. Con 45 g di grassi resterebbero 99 g di carboidrati.
      const cut = startingTargets('cut', SMALL_WOMAN);
      expect(cut.target).toEqual({ kcal: 1200, protein_g: 100, carbs_g: 101, fat_g: 44 });
      expect(cut.limit).toBe('minimum');
    });

    it('uomo: non scende sotto 1500', () => {
      // 1336,25 × 1,2 × 0,8 = 1282,8.
      const cut = startingTargets('cut', SMALL_MAN);
      expect(cut.target).toEqual({ kcal: 1500, protein_g: 120, carbs_g: 134, fat_g: 54 });
      expect(cut.limit).toBe('minimum');
    });

    it('ma mai sopra il mantenimento', () => {
      // 914 × 1,2 = 1096,8: già sotto 1200.
      const cut = startingTargets('cut', OLDER);
      expect(cut.target).toEqual(startingTargets('maintenance', OLDER).target);
      expect(cut.target.kcal).toBe(1100);
      expect(cut.limit).toBe('maintenance');
    });

    it('gli altri obiettivi non hanno un minimo', () => {
      expect(startingTargets('maintenance', OLDER).limit).toBeNull();
      expect(startingTargets('bulk', OLDER).target.kcal).toBe(1210);
    });
  });

  describe('almeno 100 g di carboidrati', () => {
    it('si riducono prima i grassi, e solo quanto basta', () => {
      // 1330 − 400 − 480 = 450 kcal: 50 g di grassi invece di 54.
      const cut = startingTargets('cut', { ...WOMAN, activity: '0-1' });
      expect(cut.target).toEqual({ kcal: 1330, protein_g: 120, carbs_g: 100, fat_g: 50 });
      expect(cut.proteinPerKg).toBe(2);
      expect(cut.fatPerKg).toBeCloseTo(50 / 60, 6);
    });

    it('poi le proteine, con i grassi fermi a 0,6 g/kg', () => {
      // BMI 35,7: 58,8 kg. Grassi 35 g; (1100 − 400 − 315) / 4 = 96 g di proteine.
      const { target, proteinPerKg, fatPerKg } = startingTargets('maintenance', OLDER);
      expect(target).toEqual({ kcal: 1100, protein_g: 96, carbs_g: 100, fat_g: 35 });
      expect(fatPerKg).toBe(0.6);
      expect(proteinPerKg).toBeCloseTo(96 / 58.8, 6);
    });

    it('se non basta resta quello che viene', () => {
      // 1241,5 a riposo: 1250. Grassi 44 g, proteine 118 g: (1250 − 472 − 396) / 4 = 95,5.
      const cut = startingTargets('cut', OLDER_WOMAN);
      expect(cut.target).toEqual({ kcal: 1250, protein_g: 118, carbs_g: 96, fat_g: 44 });
      expect(cut.proteinPerKg).toBe(1.6);
      expect(cut.fatPerKg).toBe(0.6);
      expect(cut.limit).toBe('basal');
    });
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
                const maintenance = startingTargets('maintenance', measures).target.kcal;
                const least = Math.min(maintenance, sex === 'male' ? 1500 : 1200);
                const ok =
                  macroBalance(target)?.ok === true &&
                  Object.values(target).every((value) => Number.isInteger(value) && value >= 0) &&
                  target.kcal >= basalKcal(measures) &&
                  target.kcal % 10 === 0 &&
                  (goal !== 'cut' || (target.kcal >= least && target.kcal <= maintenance)) &&
                  proteinPerKg >= 1.6 &&
                  proteinPerKg <= 2 &&
                  fatPerKg >= 0.6 &&
                  fatPerKg <= 0.9 &&
                  // Le proteine si toccano solo con i grassi al minimo.
                  (proteinPerKg === 2 || fatPerKg === 0.6) &&
                  // Sotto i 100 g solo se non c'è più niente da ridurre.
                  (target.carbs_g >= 100 || (proteinPerKg === 1.6 && fatPerKg === 0.6));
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
      'Stima con la formula di Mifflin-St Jeor e 4–5 allenamenti a settimana. Proteine: 2 g per kg. Grassi: 0,9 g per kg. Carboidrati: calorie restanti.',
    ]);
  });

  it("dice di quanto si sposta con l'obiettivo", () => {
    expect(explain('cut', MAN)[0]).toContain('a settimana, ridotta del 20% per il Cut.');
    expect(explain('bulk', { ...MAN, activity: '6+' })[0]).toContain(
      'e 6 o più allenamenti a settimana, aumentata del 10% per il Bulk.',
    );
  });

  it('il Cut fermato al metabolismo basale lo dice, senza promettere il 20%', () => {
    const [formula, note] = explain('cut', { ...WOMAN, activity: '0-1' });
    expect(formula).not.toContain('20%');
    expect(note).toBe('Nel Cut il target di calorie non scende sotto il consumo a riposo (metabolismo basale).');
  });

  it('con un peso già basso spiega perché non propone il Cut, in modo neutro', () => {
    const [formula, note] = explain('cut', { ...WOMAN, weightKg: 45 });
    expect(formula).not.toContain('20%');
    expect(note).toBe(
      'Il rapporto tra peso e altezza è sotto la soglia per il Cut: i target proposti sono quelli del Mantenimento.',
    );
  });

  it('dice il peso su cui conta proteine e grassi, se non è quello scritto', () => {
    const [formula, note] = explain('maintenance', { ...MAN, weightKg: 120 });
    expect(formula).toContain('Proteine: 2 g per kg. Grassi: 0,9 g per kg.');
    // 30 × 1,78² = 95,05 kg.
    expect(note).toBe('Proteine e grassi sono calcolati su 95 kg, in base all’altezza.');
  });

  it('tace se, al chilo, è il peso scritto', () => {
    // BMI 30,1: 30 × 1,65² = 81,7 kg, che si leggerebbe 82.
    const measures: Measures = { ...WOMAN, weightKg: 82 };
    expect(explain('maintenance', measures)).toHaveLength(1);
    expect(explain('maintenance', { ...measures, weightKg: 82.4 })).toHaveLength(1);
    expect(explain('maintenance', { ...measures, weightKg: 84 })[1]).toContain('calcolati su 82 kg');
  });

  it('dice quando ha agito il minimo di calorie', () => {
    const [formula, note] = explain('cut', SMALL_WOMAN);
    expect(formula).not.toContain('20%');
    expect(note).toBe('Nel Cut il target di calorie non scende sotto 1200 kcal.');
    expect(explain('cut', SMALL_MAN)[1]).toBe('Nel Cut il target di calorie non scende sotto 1500 kcal.');
    expect(explain('cut', OLDER)[1]).toBe(
      'Le calorie del Mantenimento sono già sotto il limite minimo del Cut: i target proposti sono quelli del Mantenimento.',
    );
  });

  it('i grammi per chilo sono quelli usati davvero', () => {
    expect(explain('cut', SMALL_WOMAN)[0]).toContain(
      'Proteine: 2 g per kg. Grassi: 0,88 g per kg. Carboidrati: calorie restanti.',
    );
    expect(explain('cut', OLDER_WOMAN)[0]).toContain(
      'Proteine: 1,6 g per kg. Grassi: 0,6 g per kg.',
    );
  });
});

describe('currentTargetText', () => {
  it('dice il target che la proposta sostituisce', () => {
    expect(currentTargetText({ kcal: 2800, protein_g: 240, carbs_g: 300, fat_g: 70 })).toBe(
      'Target attuali: 2800 kcal, 240 g di proteine, 300 g di carboidrati, 70 g di grassi.',
    );
  });

  it('salta i valori non impostati, e senza target non c’è', () => {
    expect(currentTargetText({ kcal: null, protein_g: 162.5, carbs_g: null, fat_g: null })).toBe(
      'Target attuali: 162,5 g di proteine.',
    );
    expect(
      currentTargetText({ kcal: null, protein_g: null, carbs_g: null, fat_g: null }),
    ).toBeNull();
  });
});
