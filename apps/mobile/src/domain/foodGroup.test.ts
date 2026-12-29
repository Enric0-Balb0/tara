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

  describe('nomi commerciali, che non cominciano da ciò che l’alimento è', () => {
    it.each<[string, FoodGroup]>([
      ['Excellence 85% Cacao Fondente Deciso', 'sweets'],
      ['85% Cacao FONDENTE', 'sweets'],
      ['Fior di sale fondente', 'sweets'],
      ["Scorze d'arancia candite fondente", 'sweets'],
      ['Snack Friends Arachidi', 'nuts'],
      ['avena drink Natural', 'drinks'],
      ['Protein yogurt', 'dairy'],
      ['Chocolate Granola', 'grains'],
      ['I leggeri, acqua e farina', 'grains'],
    ])('un gusto o un ingrediente cede a ciò che viene dopo: "%s" va in %s', (name, group) =>
      expect(guessFoodGroup(name)).toBe(group),
    );

    it.each<[string, FoodGroup]>([
      ['Bistecca di merluzzo grigliata', 'fish'],
      ['Filetto di salmone', 'fish'],
      ['Paté di olive', 'fats'],
      ['Crema di ceci', 'legumes'],
      ['Bistecca di manzo', 'meat'],
      ['Straccetti di soia', 'legumes'],
      ['Affettato vegetale', 'legumes'],
    ])('un taglio o una forma cede all’alimento: "%s" va in %s', (name, group) =>
      expect(guessFoodGroup(name)).toBe(group),
    );

    it.each<[string, FoodGroup]>([
      ['Cacao amaro in polvere', 'drinks'],
      ['Limone e zenzero', 'fruit'],
      ['Mais dolce', 'vegetables'],
      ['Mandorla', 'nuts'],
      ['Crema alle nocciole e cacao', 'sweets'],
      ['Bistecca', 'meat'],
    ])('da sola, o tra parole deboli, decide la prima: "%s" va in %s', (name, group) =>
      expect(guessFoodGroup(name)).toBe(group),
    );

    it.each<[string, FoodGroup]>([
      ['Limone al miele', 'fruit'],
      ['Crema al limone', 'sweets'],
      ['Bistecca con patate', 'meat'],
      ['Filetto al pepe verde', 'meat'],
    ])('dopo «con» o «al» c’è un ingrediente, che non vince: "%s" va in %s', (name, group) =>
      expect(guessFoodGroup(name)).toBe(group),
    );

    it.each<[string, FoodGroup]>([
      ["Ananas in scatola, succo d'ananas, sgocciolato", 'fruit'],
      ['Soia, semi interi', 'legumes'],
      ['Preparato 3000, tonno', 'fish'],
      ['Patatine fritte, surgelate', 'vegetables'],
    ])('decide la prima parte del nome, fino alla virgola: "%s" va in %s', (name, group) =>
      expect(guessFoodGroup(name)).toBe(group),
    );

    it.each<[string, FoodGroup]>([
      ['Dolce di riso al caramello', 'sweets'],
      ['Snack salati soffiati, gusto patata', 'sweets'],
      ['Snack salati o cracker di riso', 'sweets'],
      ['Wurstel cocktail', 'meat'],
      ['Fish burger', 'ready'],
      ['Crema di marroni', 'sweets'],
    ])('le parole deboli non tolgono la categoria giusta: "%s" va in %s', (name, group) =>
      expect(guessFoodGroup(name)).toBe(group),
    );

    it.each<[string, FoodGroup]>([
      ['Excellence 78% Cacao', 'sweets'],
      ['Noir cacao 70%', 'sweets'],
      ['100% cacao in polvere', 'drinks'],
      ['Bevanda di avena, 5% cacao', 'drinks'],
      ['Biscotti con 20% di cacao', 'sweets'],
    ])('una percentuale di cacao è cioccolato: "%s" va in %s', (name, group) =>
      expect(guessFoodGroup(name)).toBe(group),
    );

    it.each<[string, FoodGroup]>([
      ['Spaghettini n. 3', 'grains'],
      ['Pan Bauletto Integrale', 'grains'],
      ["Lasagne all'uovo", 'grains'],
      ['American Sandwich bianco', 'grains'],
      ['Orzo solubile biologico', 'drinks'],
      ['Estathé limone', 'drinks'],
      ['Pringles paprika', 'sweets'],
      ['Peanut butter', 'nuts'],
      ['Sauce soja', 'fats'],
      ['Smoked Salmon', 'fish'],
      ['Cottage Cheese', 'dairy'],
      ['18 bastoncini', 'fish'],
      ['Bastoncini di spinaci', 'vegetables'],
      ['Melatonina e Magnesio', 'supplements'],
      ['Protein bar', 'supplements'],
      ['Burro arachidi', 'nuts'],
      ['Latte avena', 'drinks'],
      ['Omega-3 Fish oil', 'supplements'],
      ['Tè verde', 'drinks'],
      ['Thè al limone', 'drinks'],
      ['The Protein Deal', 'supplements'],
      ['Oro Saiwa', 'sweets'],
      ['YoPro fragola', 'dairy'],
      ['Total 0% Fage', 'dairy'],
      ['Burger di tacchino', 'meat'],
      ['Burger di pollo', 'meat'],
      ['Cocco rapè', 'nuts'],
    ])('riconosce i nomi usati sulle confezioni: "%s" va in %s', (name, group) =>
      expect(guessFoodGroup(name)).toBe(group),
    );
  });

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
