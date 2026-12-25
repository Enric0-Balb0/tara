import { describe, expect, it } from 'vitest';

import { addedNotice, pantryNotice, parseAdded, serializeAdded } from './addedNotice';

const EGG_WHITE = { name: "Albume d'uovo", state: 'raw' } as const;
const GRAMS = { quantity: 200, pieces: null };

describe('addedNotice: che cosa è entrato e dove', () => {
  it('nel diario, con il pasto', () => {
    expect(addedNotice({ kind: 'meal', name: 'Pranzo' }, EGG_WHITE, GRAMS, 'g')).toEqual({
      text: "Alimento aggiunto a Pranzo: Albume d'uovo, 200 g",
      spoken: "Alimento aggiunto a Pranzo: Albume d'uovo, 200 grammi",
    });
  });

  it('nel piano, senza due volte i due punti', () => {
    expect(addedNotice({ kind: 'plan', mealName: 'Pranzo' }, EGG_WHITE, GRAMS, 'g')).toEqual({
      text: "Alimento aggiunto al piano: Pranzo · Albume d'uovo, 200 g",
      spoken: "Alimento aggiunto al piano: Pranzo. Albume d'uovo, 200 grammi",
    });
  });

  it('in un pasto salvato, a pezzi: a voce anche i grammi', () => {
    const amount = { quantity: 66, pieces: { count: 2, name: 'uovo' } };
    expect(addedNotice({ kind: 'savedMeal' }, EGG_WHITE, amount, 'g')).toEqual({
      text: "Alimento aggiunto al pasto salvato: Albume d'uovo, 2 uova",
      spoken: "Alimento aggiunto al pasto salvato: Albume d'uovo, 2 uova, 66 grammi",
    });
  });

  it('in una ricetta', () => {
    expect(addedNotice({ kind: 'recipe' }, EGG_WHITE, GRAMS, 'g').text).toBe(
      "Alimento aggiunto alla ricetta: Albume d'uovo, 200 g",
    );
  });

  it('dice cotto, e i millilitri di un liquido', () => {
    const cooked = { name: 'Brodo', state: 'cooked' } as const;
    const { text, spoken } = addedNotice({ kind: 'meal', name: 'Cena' }, cooked, GRAMS, 'ml');
    expect(text).toBe('Alimento aggiunto a Cena: Brodo, cotto, 200 ml');
    expect(spoken).toBe('Alimento aggiunto a Cena: Brodo, cotto, 200 millilitri');
  });
});

describe('pantryNotice', () => {
  it('dice che cosa è entrato in Dispensa, senza quantità', () => {
    const text = 'Alimento aggiunto alla Dispensa: Gallette di mais';
    expect(pantryNotice('f1', ' Gallette di mais ')).toEqual({ id: 'f1', text, spoken: text });
  });
});

describe('l’avviso nel parametro della route', () => {
  it('torna com’era, anche con virgolette e percentuali nel nome', () => {
    const added = { id: '1', text: 'Latte "1,5%", 200 ml', spoken: 'Latte, 200 millilitri' };
    expect(parseAdded(serializeAdded(added))).toEqual(added);
  });

  it('due aggiunte uguali hanno parametri diversi', () => {
    const same = { text: 'a', spoken: 'a' };
    expect(serializeAdded({ id: '1', ...same })).not.toBe(serializeAdded({ id: '2', ...same }));
  });

  it('un parametro assente o illeggibile vale come nessun avviso', () => {
    for (const param of [undefined, '', '{', 'null', '3', '{"id":"1","text":"a"}']) {
      expect(parseAdded(param)).toBeNull();
    }
  });
});
