import { describe, expect, it } from 'vitest';

import {
  contentOf,
  PANTRY_SECTIONS,
  RECIPE_TEXT,
  SAVED_MEAL_TEXT,
  savedMealContentLabel,
  spokenItemName,
} from './pantry';

describe('contenuto di un pasto salvato (RF-30)', () => {
  it('conta alimenti e ricette, al singolare e al plurale', () => {
    expect(savedMealContentLabel({ foodCount: 1, recipeCount: 1 })).toBe('1 alimento e 1 ricetta');
    expect(savedMealContentLabel({ foodCount: 2, recipeCount: 1 })).toBe('2 alimenti e 1 ricetta');
    expect(savedMealContentLabel({ foodCount: 1, recipeCount: 3 })).toBe('1 alimento e 3 ricette');
  });

  it('non dice ciò che non c’è: niente "0 ricette" né "0 alimenti"', () => {
    expect(savedMealContentLabel({ foodCount: 1, recipeCount: 0 })).toBe('1 alimento');
    expect(savedMealContentLabel({ foodCount: 3, recipeCount: 0 })).toBe('3 alimenti');
    expect(savedMealContentLabel({ foodCount: 0, recipeCount: 1 })).toBe('1 ricetta');
    expect(savedMealContentLabel({ foodCount: 0, recipeCount: 2 })).toBe('2 ricette');
  });

  it('un pasto a cui si sono tolte tutte le voci è vuoto', () => {
    expect(savedMealContentLabel({ foodCount: 0, recipeCount: 0 })).toBe('vuoto');
  });

  it('contentOf conta le voci lette dal pasto', () => {
    expect(contentOf([{ isRecipe: false }, { isRecipe: true }, { isRecipe: false }])).toEqual({
      foodCount: 2,
      recipeCount: 1,
    });
    expect(contentOf([])).toEqual({ foodCount: 0, recipeCount: 0 });
  });

  it('il lettore dello schermo dice quale voce è una ricetta', () => {
    expect(spokenItemName({ foodName: 'Pancake', isRecipe: true })).toBe('Pancake, ricetta');
    expect(spokenItemName({ foodName: 'Avena', isRecipe: false })).toBe('Avena');
  });
});

describe('sezioni della Dispensa', () => {
  it('sono sempre tre, ognuna con la frase che la spiega e il suo pulsante', () => {
    expect(PANTRY_SECTIONS.map(({ title, add }) => [title, add])).toEqual([
      ['I tuoi alimenti', 'Nuovo alimento'],
      ['Ricette', 'Nuova ricetta'],
      ['Pasti salvati', 'Nuovo pasto'],
    ]);
    // Le stesse parole dell'editor della ricetta e del pasto nuovo.
    const textOf = (key: string) => PANTRY_SECTIONS.find((section) => section.key === key)?.text;
    expect(textOf('recipes')).toBe(RECIPE_TEXT);
    expect(textOf('meals')).toBe(SAVED_MEAL_TEXT);
  });
});
