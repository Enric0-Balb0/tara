/**
 * Ricette e pasti salvati (RF-20, RF-30): che cosa sono, con le stesse parole ovunque, e che
 * cosa contiene un pasto. Una ricetta è un alimento fatto di ingredienti; un pasto salvato è un
 * elenco di alimenti e ricette da registrare insieme.
 */

/** Che cos'è una ricetta: in Dispensa e in cima a una ricetta nuova. */
export const RECIPE_TEXT = 'Alimenti con i loro grammi, uniti in un piatto solo.';

/** Che cos'è un pasto salvato: in Dispensa e in cima a un pasto nuovo. */
export const SAVED_MEAL_TEXT = 'Alimenti e ricette che mangi insieme, da registrare con un tocco.';

export type PantrySectionKey = 'foods' | 'recipes' | 'meals';

/**
 * Le tre sezioni della Dispensa, sempre presenti anche vuote: chi inizia deve sapere che le
 * ricette e i pasti salvati esistono, e in che cosa sono diversi.
 */
export const PANTRY_SECTIONS: readonly {
  key: PantrySectionKey;
  /** Nel selettore, dove lo spazio è poco. */
  tab: string;
  title: string;
  text: string;
  add: string;
  empty: string;
}[] = [
  {
    key: 'foods',
    tab: 'Alimenti',
    title: 'I tuoi alimenti',
    text: "I prodotti che inserisci tu: copi l'etichetta una volta, poi li cerchi come gli altri.",
    add: 'Nuovo alimento',
    empty: 'Nessun alimento, per ora.',
  },
  {
    key: 'recipes',
    tab: 'Ricette',
    title: 'Ricette',
    text: RECIPE_TEXT,
    add: 'Nuova ricetta',
    empty: 'Nessuna ricetta, per ora.',
  },
  {
    key: 'meals',
    tab: 'Pasti',
    title: 'Pasti salvati',
    text: SAVED_MEAL_TEXT,
    add: 'Nuovo pasto',
    empty:
      'Nessun pasto salvato, per ora. Puoi salvarne uno anche da Oggi, con «Salva come pasto».',
  },
];

/** Quante voci di un pasto salvato sono alimenti e quante ricette. */
export interface SavedMealContent {
  foodCount: number;
  recipeCount: number;
}

export function contentOf(items: readonly { isRecipe: boolean }[]): SavedMealContent {
  const recipeCount = items.filter((item) => item.isRecipe).length;
  return { foodCount: items.length - recipeCount, recipeCount };
}

/** "2 alimenti e 1 ricetta": solo ciò che c'è, mai "0 ricette"; "vuoto" senza voci. */
export function savedMealContentLabel({ foodCount, recipeCount }: SavedMealContent): string {
  const parts: string[] = [];
  if (foodCount > 0) parts.push(foodCount === 1 ? '1 alimento' : `${foodCount} alimenti`);
  if (recipeCount > 0) parts.push(recipeCount === 1 ? '1 ricetta' : `${recipeCount} ricette`);
  return parts.length === 0 ? 'vuoto' : parts.join(' e ');
}

/** Il nome di una voce per il lettore dello schermo: "Pancake, ricetta", "Avena". */
export function spokenItemName(item: { foodName: string; isRecipe: boolean }): string {
  return item.isRecipe ? `${item.foodName}, ricetta` : item.foodName;
}
