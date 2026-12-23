import { describe, expect, it } from 'vitest';

import { FOOD_GROUPS, type FoodGroup, groupFoods, guessFoodGroup, isFoodGroup } from './foodGroup';

const EXPECTED: Record<FoodGroup, string[]> = {
  meat: ['Petto di pollo', 'Prosciutto crudo', 'Bresaola', 'Macinato di manzo', 'Noce di vitello'],
  fish: ['Salmone affumicato', "Tonno all'olio d'oliva", 'Merluzzo', 'Uova di lompo'],
  eggs: ["Albume d'uovo", 'Uovo di gallina', 'Uova', 'Uova biologiche'],
  dairy: ['Yogurt alla fragola', 'Skyr bianco', 'Fiocchi di latte', 'Latte intero', 'Mozzarella'],
  legumes: ['Ceci in scatola', 'Tofu', 'Lenticchie secche', 'Hummus di ceci', 'Proteine di soia'],
  grains: ["Fiocchi d'avena", 'Riso basmati', 'Pane integrale', "Pasta all'uovo, secca", 'Farina di ceci'],
  vegetables: ['Zucchine', 'Patata, senza pelle', 'Passata di pomodoro', 'Piselli surgelati'],
  fruit: ['Mela', 'Banana', 'Fichi d’India', 'Frutti di bosco'],
  nuts: ['Burro di arachidi', 'Burro d’arachidi', 'Mandorle con pelle', 'Semi di chia'],
  fats: ['Olio extravergine di oliva', 'Olio di semi di girasole', 'Burro', 'Latte di cocco'],
  sweets: ['Biscotti al burro', 'Cioccolato fondente alle nocciole', 'Crema di nocciole', 'Miele'],
  drinks: ['Latte di mandorla', 'Caffè', "Succo d'arancia", 'Acqua minerale'],
  ready: ['Pizza margherita', 'Lasagne alla bolognese', 'Insalata di riso', 'Torta salata'],
  supplements: ['Whey isolate cacao', 'Proteine in polvere', 'Barretta proteica al cocco', 'Creatina', 'Proteine isolate vaniglia', 'Proteine', 'Proteine vegetali in polvere', 'Caseine micellari'],
  other: ['Omogeneizzato di pollo', 'Xyz 3000', ''],
};

describe('guessFoodGroup', () => {
  it.each(Object.entries(EXPECTED).flatMap(([group, names]) => names.map((name) => [name, group])))(
    '"%s" va in %s',
    (name, group) => expect(guessFoodGroup(name ?? '')).toBe(group),
  );

  it('non guarda accenti, maiuscole e punteggiatura', () => {
    expect(guessFoodGroup('  CAFFÈ (macinato)')).toBe('drinks');
    expect(guessFoodGroup('caffe')).toBe('drinks');
  });
});

describe('groupFoods', () => {
  it('segue l’ordine della tassonomia, tiene quello degli alimenti e salta le categorie vuote', () => {
    const foods = [
      { id: 'mela', group: 'fruit' as const },
      { id: 'albume', group: 'eggs' as const },
      { id: 'pera', group: 'fruit' as const },
    ];
    expect(groupFoods(foods)).toEqual([
      { group: 'eggs', title: 'Uova', data: [foods[1]] },
      { group: 'fruit', title: 'Frutta', data: [foods[0], foods[2]] },
    ]);
    expect(groupFoods([])).toEqual([]);
  });

  it('riconosce solo le categorie della tassonomia', () => {
    expect(FOOD_GROUPS.every(({ key }) => isFoodGroup(key))).toBe(true);
    expect(isFoodGroup('Uova')).toBe(false);
    expect(isFoodGroup(3)).toBe(false);
  });
});
