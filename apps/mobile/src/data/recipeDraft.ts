/**
 * Bozza della ricetta in modifica (RF-20): vive in memoria, a livello di modulo, perché la
 * scelta degli ingredienti attraversa altre schermate (ricerca, scheda) e deve ritrovarla.
 * Si salva solo con "Salva la ricetta"; `clearDraft` la butta.
 */

import { useSyncExternalStore } from 'react';

import type { BaseUnit, FoodState } from '@/domain/food';
import { parseLabelValue } from '@/domain/foodForm';
import type { Amount, Pieces } from '@/domain/pieces';
import type { RecipeYield } from '@/domain/recipe';
import { formChanged } from '@/domain/unsavedForm';

export interface DraftItem {
  key: string;
  foodId: string;
  foodName: string;
  foodState: FoodState;
  /** Un liquido si pesa in ml: nel totale della ricetta 1 ml vale 1 g. */
  baseUnit: BaseUnit;
  gramsRaw: number;
  /** Come si è inserita la quantità (RF-41): "2 uova"; null se in grammi. */
  pieces: Pieces | null;
}

/** La resa come si scrive: il testo resta com'è finché non si salva. */
export interface DraftYield {
  mode: 'portions' | 'weight';
  text: string;
}

export interface RecipeDraft {
  /** null per una ricetta nuova. */
  recipeId: string | null;
  name: string;
  yield: DraftYield;
  items: DraftItem[];
}

function emptyDraft(): RecipeDraft {
  return { recipeId: null, name: '', yield: { mode: 'portions', text: '1' }, items: [] };
}

let draft: RecipeDraft = emptyDraft();
/** La bozza com'era all'apertura: dice se uscendo si perde qualcosa. */
let opened: RecipeDraft = draft;
let counter = 0;
const listeners = new Set<() => void>();

function set(next: RecipeDraft) {
  draft = next;
  for (const listener of listeners) listener();
}

export function getDraft(): RecipeDraft {
  return draft;
}

export function subscribeDraft(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** Parte da una bozza nuova, o da quella di una ricetta esistente. */
export function startDraft(initial?: Partial<RecipeDraft>): void {
  opened = { ...emptyDraft(), ...initial };
  set(opened);
}

export function clearDraft(): void {
  startDraft();
}

/** Ciò che si salva della ricetta: la chiave di un ingrediente cambia rimettendolo uguale. */
const saved = ({ name, yield: recipeYield, items }: RecipeDraft) => ({
  name,
  yield: recipeYield,
  items: items.map(({ foodId, gramsRaw, pieces }) => ({ foodId, gramsRaw, pieces })),
});

/** Se la bozza è diversa da com'era all'apertura. */
export function draftChanged(): boolean {
  return formChanged(saved(opened), saved(draft));
}

export function setName(name: string): void {
  set({ ...draft, name });
}

/** Cambiare modo svuota il testo: porzioni e grammi non si confondono. */
export function setYieldMode(mode: DraftYield['mode']): void {
  if (mode === draft.yield.mode) return;
  set({ ...draft, yield: { mode, text: mode === 'portions' ? '1' : '' } });
}

export function setYieldText(text: string): void {
  set({ ...draft, yield: { ...draft.yield, text } });
}

export function addItem(
  food: { id: string; name: string; state: FoodState; baseUnit: BaseUnit },
  { quantity, pieces }: Amount,
): void {
  const item: DraftItem = {
    key: `item-${++counter}`,
    foodId: food.id,
    foodName: food.name,
    foodState: food.state,
    baseUnit: food.baseUnit,
    gramsRaw: quantity,
    pieces,
  };
  set({ ...draft, items: [...draft.items, item] });
}

export function setItemAmount(key: string, { quantity, pieces }: Amount): void {
  set({
    ...draft,
    items: draft.items.map((item) =>
      item.key === key ? { ...item, gramsRaw: quantity, pieces } : item,
    ),
  });
}

export function removeItem(key: string): void {
  set({ ...draft, items: draft.items.filter((item) => item.key !== key) });
}

/** La resa valida (porzioni o peso cotto positivi), o null se il testo non lo è. */
export function readYield(value: DraftYield): RecipeYield | null {
  const number = parseLabelValue(value.text);
  if (number === null || number === undefined || number <= 0) return null;
  return value.mode === 'portions'
    ? { mode: 'portions', portions: number }
    : { mode: 'weight', cookedWeightG: number };
}

export function useRecipeDraft(): RecipeDraft {
  return useSyncExternalStore(subscribeDraft, getDraft, getDraft);
}

export function useDraftChanged(): boolean {
  return useSyncExternalStore(subscribeDraft, draftChanged, draftChanged);
}
