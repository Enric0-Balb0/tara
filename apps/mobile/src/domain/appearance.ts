/**
 * L'aspetto dell'app scelto dall'utente (RF-161, RF-162): avatar, tema e che cosa mostra Oggi.
 * Sta in una sola impostazione (`user_setting`, chiave `appearance`), come JSON. Cambia solo ciò
 * che si vede: diario, target e colori dei macro (RF-59) stanno altrove.
 */

import { oneOf, storedObject } from './storedJson';

/** I soggetti degli avatar; la chiave è quella salvata e non cambia mai. */
export const AVATARS = [
  { key: 'disco', label: 'Disco' },
  { key: 'bilanciere', label: 'Bilanciere' },
  { key: 'manubrio', label: 'Manubrio' },
  { key: 'kettlebell', label: 'Kettlebell' },
  { key: 'bilancia', label: 'Bilancia' },
  { key: 'peso', label: 'Peso' },
  { key: 'shaker', label: 'Shaker' },
  { key: 'fiamma', label: 'Fiamma' },
  { key: 'pancake', label: 'Pancake' },
  { key: 'uovo', label: 'Uovo' },
  { key: 'banana', label: 'Banana' },
  { key: 'avocado', label: 'Avocado' },
] as const;
export type AvatarId = (typeof AVATARS)[number]['key'];

/** I fondi degli avatar; il primo è il predefinito. */
export const AVATAR_COLOR_NAMES = [
  { key: 'ghisa', label: 'Ghisa' },
  { key: 'petrolio', label: 'Petrolio' },
  { key: 'notte', label: 'Notte' },
  { key: 'prugna', label: 'Prugna' },
  { key: 'cuoio', label: 'Cuoio' },
  { key: 'bosco', label: 'Bosco' },
] as const;
export type AvatarColorId = (typeof AVATAR_COLOR_NAMES)[number]['key'];

export const THEMES = [
  // Tre scelte in riga: per esteso non ci starebbe.
  { key: 'system', label: 'Sistema', spoken: 'Tema di sistema' },
  { key: 'dark', label: 'Scuro' },
  { key: 'light', label: 'Chiaro' },
] as const;
export type ThemeChoice = (typeof THEMES)[number]['key'];

export const GOAL_DISPLAYS = [
  { key: 'logged', label: 'Registrato' },
  { key: 'remaining', label: 'Rimanente' },
] as const;
export type GoalDisplay = (typeof GOAL_DISPLAYS)[number]['key'];

/** Il macro accanto alle kcal negli elenchi di alimenti, con la sua intestazione di colonna. */
export const FOOD_COLUMNS = [
  { key: 'protein', label: 'Proteine', code: 'protein_g', short: 'prot.', spoken: 'proteine' },
  { key: 'carbs', label: 'Carboidrati', code: 'carbs_g', short: 'carb.', spoken: 'carboidrati' },
  { key: 'fat', label: 'Grassi', code: 'fat_g', short: 'grassi', spoken: 'grassi' },
] as const;
export type FoodColumn = (typeof FOOD_COLUMNS)[number];

/** Le righe di Oggi che si possono nascondere. Kcal, proteine, carboidrati e grassi restano. */
export type HideableRow = 'water';

export interface Appearance {
  /** null: le iniziali del nome. */
  avatar: AvatarId | null;
  avatar_color: AvatarColorId;
  theme: ThemeChoice;
  goals: GoalDisplay;
  /** Righe nascoste, comprese quelle che solo una versione più nuova conosce. */
  hidden: readonly string[];
  column: FoodColumn['key'];
  /** "Mostra i traguardi" (RF-163): spento, né in Profilo né in Oggi. */
  achievements: boolean;
}

export const DEFAULT_APPEARANCE: Appearance = {
  avatar: null,
  avatar_color: 'ghisa',
  theme: 'system',
  goals: 'logged',
  hidden: [],
  column: 'protein',
  achievements: true,
};

/** L'aspetto salvato: un JSON illeggibile, o un campo sconosciuto, vale il predefinito. */
export function parseAppearance(text: string | null): Appearance {
  const stored = storedObject(text) ?? {};
  return {
    avatar: oneOf(AVATARS, stored.avatar),
    avatar_color: oneOf(AVATAR_COLOR_NAMES, stored.avatar_color) ?? DEFAULT_APPEARANCE.avatar_color,
    theme: oneOf(THEMES, stored.theme) ?? DEFAULT_APPEARANCE.theme,
    goals: oneOf(GOAL_DISPLAYS, stored.goals) ?? DEFAULT_APPEARANCE.goals,
    hidden: Array.isArray(stored.hidden)
      ? stored.hidden.filter((row): row is string => typeof row === 'string')
      : DEFAULT_APPEARANCE.hidden,
    column: oneOf(FOOD_COLUMNS, stored.column) ?? DEFAULT_APPEARANCE.column,
    achievements:
      typeof stored.achievements === 'boolean'
        ? stored.achievements
        : DEFAULT_APPEARANCE.achievements,
  };
}

export const isShown = (hidden: readonly string[], row: HideableRow): boolean =>
  !hidden.includes(row);

/** Le righe nascoste dopo aver mostrato o nascosto `row`; le altre restano. */
export function withRow(hidden: readonly string[], row: HideableRow, shown: boolean): string[] {
  const others = hidden.filter((key) => key !== row);
  return shown ? others : [...others, row];
}

/** La riga "Oggi e Piano" in Impostazioni: "Target registrato, acqua visibile, proteine". */
export function todaySummary({ goals, hidden, column }: Appearance): string {
  return [
    goals === 'logged' ? 'Target registrato' : 'Target rimanente',
    isShown(hidden, 'water') ? 'acqua visibile' : 'acqua nascosta',
    foodColumn(column).spoken,
  ].join(', ');
}

export function foodColumn(key: FoodColumn['key']): FoodColumn {
  return FOOD_COLUMNS.find((column) => column.key === key) ?? FOOD_COLUMNS[0];
}

/**
 * Il tema da usare: quello scelto, o quello del telefono (il chiaro solo se il telefono lo
 * chiede, altrimenti lo scuro).
 */
export function schemeFor(
  choice: ThemeChoice,
  system: string | null | undefined,
): 'dark' | 'light' {
  if (choice !== 'system') return choice;
  return system === 'light' ? 'light' : 'dark';
}

/** Il nome di un soggetto; null: le iniziali. */
export function avatarName(avatar: AvatarId | null): string {
  return AVATARS.find(({ key }) => key === avatar)?.label ?? 'Iniziali';
}

/** "EB" per "Enrico Balbo", "M" per "Marco"; null senza un nome da cui prenderle. */
export function initials(name: string | null): string | null {
  const letters = (name ?? '')
    .split(/\s+/)
    .flatMap((word) => word.match(/[\p{L}\p{N}]/u)?.[0] ?? []);
  const [first, last] = [letters[0], letters.at(-1)];
  if (first === undefined || last === undefined) return null;
  return (letters.length > 1 ? first + last : first).toUpperCase();
}
