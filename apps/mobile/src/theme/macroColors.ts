/**
 * Colori dei macro scelti dall'utente (RF-59; docs/design.md, "Colori personalizzati"). Per
 * ogni macro una tavolozza di tinte, ognuna con il valore del tema scuro e del chiaro; il
 * predefinito è il token di `colors.ts`. Nel tema scuro ogni macro ha la sua fascia di
 * luminosità, così proteine, carboidrati e grassi restano distinguibili qualunque tinta si
 * scelga. Una tinta che non si legge sul tema viene corretta e lo si dice.
 */

import { contrastRatio, ensureContrast } from '@/domain/contrast';

import { type ColorToken, colors, MACRO_TOKENS, type MacroToken, type Scheme } from './colors';

export interface MacroTint {
  /** Id salvato nelle impostazioni: non cambia mai. */
  id: string;
  name: string;
  dark: string;
  light: string;
}

/** Per macro, l'id della tinta scelta; un macro assente usa il predefinito. */
export type MacroColorChoice = Partial<Record<MacroToken, string>>;

const tint = (id: string, name: string, dark: string, light: string): MacroTint => ({
  id,
  name,
  dark,
  light,
});

export const MACRO_PALETTES: Record<MacroToken, readonly MacroTint[]> = {
  // Scuro: luminosità tra 0,29 e 0,34 (bordeaux corretto: 0,27).
  protein: [
    tint('corallo', 'Corallo', '#FF7055', '#C2412D'),
    tint('fuoco', 'Fuoco', '#FF5A5F', '#C8102E'),
    tint('lampone', 'Lampone', '#FF5C8A', '#C2185B'),
    tint('rosa', 'Rosa', '#FF66A3', '#B0306A'),
    tint('viola', 'Viola', '#A784FF', '#6D28D9'),
    tint('arancio', 'Arancio', '#FF732E', '#B94A00'),
    // Troppo scuro nel tema scuro: si schiarisce, e la schermata lo dice.
    tint('bordeaux', 'Bordeaux', '#B02A48', '#8E1B32'),
  ],
  // Scuro: tra 0,40 e 0,47.
  carbs: [
    tint('azzurro', 'Azzurro', '#52BFFF', '#0069A8'),
    tint('cobalto', 'Cobalto', '#85ABFF', '#2449C2'),
    tint('ciano', 'Ciano', '#30C2D4', '#00727F'),
    tint('lavanda', 'Lavanda', '#B49BFF', '#5B3CC4'),
    tint('petrolio', 'Petrolio', '#38C9B4', '#00756A'),
    tint('indaco', 'Indaco', '#9CA8FF', '#3730A3'),
    tint('acciaio', 'Acciaio', '#8EB4D9', '#3B5F85'),
  ],
  // Scuro: da 0,55 in su.
  fat: [
    tint('oro', 'Oro', '#FFD34D', '#8A6A00'),
    tint('ambra', 'Ambra', '#FFB84D', '#9A5B00'),
    // Troppo chiaro nel tema chiaro: si scurisce, e la schermata lo dice.
    tint('limone', 'Limone', '#F5E04A', '#C9A800'),
    tint('lime', 'Lime', '#C6E85A', '#5A7300'),
    tint('sabbia', 'Sabbia', '#E8C88A', '#7D6338'),
    tint('pesca', 'Pesca', '#FFB98A', '#A04E1A'),
    tint('crema', 'Crema', '#F2E3A0', '#7A6A2E'),
  ],
  fiber: [
    tint('prato', 'Prato', '#5BD15B', '#2E7D32'),
    tint('smeraldo', 'Smeraldo', '#2ECC8F', '#00795A'),
    tint('salvia', 'Salvia', '#9CC49A', '#4A6B48'),
    tint('oliva', 'Oliva', '#B5C24A', '#5F6B00'),
    tint('pino', 'Pino', '#4FB286', '#1E6B4C'),
    tint('menta', 'Menta', '#6FE3B0', '#157A5A'),
    tint('erba', 'Erba', '#A6D84E', '#4D7000'),
  ],
};

/** Il predefinito ha il nome del colore del disco olimpico. */
export const MACRO_DEFAULT_NAMES: Record<MacroToken, string> = {
  protein: 'rosso',
  carbs: 'blu',
  fat: 'giallo',
  fiber: 'verde',
};

const MIN_CONTRAST = 4.5;

/**
 * Il colore stesso se si legge (≥ 4,5:1) sulla superficie e sul fondo del tema; altrimenti
 * schiarito nel tema scuro o scurito nel chiaro, fino a 4,5:1 su entrambi.
 */
export function readableMacroColor(
  color: string,
  scheme: Scheme,
): { color: string; corrected: boolean } {
  const { surface, background } = colors[scheme];
  const readable = (value: string) =>
    contrastRatio(value, surface) >= MIN_CONTRAST &&
    contrastRatio(value, background) >= MIN_CONTRAST;
  if (readable(color)) return { color, corrected: false };
  // Lo sfondo più difficile dei due è quello più vicino al colore: si corregge su entrambi.
  const fixed = ensureContrast(ensureContrast(color, surface), background);
  return { color: fixed, corrected: true };
}

function findTint(macro: MacroToken, id: string | undefined): MacroTint | undefined {
  return id === undefined ? undefined : MACRO_PALETTES[macro].find((t) => t.id === id);
}

/** La scelta salvata, tenendo solo le tinte che esistono nella tavolozza del loro macro. */
export function parseMacroColorChoice(raw: unknown): MacroColorChoice {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return {};
  const record = raw as Record<string, unknown>;
  const choice: MacroColorChoice = {};
  for (const macro of MACRO_TOKENS) {
    const id = record[macro];
    if (typeof id === 'string' && findTint(macro, id)) choice[macro] = id;
  }
  return choice;
}

/**
 * I colori del tema con i macro scelti al posto dei predefiniti, già corretti per la
 * leggibilità. Senza scelte è il tema così com'è (stesso oggetto).
 */
export function themeColors(scheme: Scheme, choice: MacroColorChoice): Record<ColorToken, string> {
  const base = colors[scheme];
  let result: Record<ColorToken, string> | null = null;
  for (const macro of MACRO_TOKENS) {
    const chosen = findTint(macro, choice[macro]);
    if (!chosen) continue;
    result ??= { ...base };
    result[macro] = readableMacroColor(chosen[scheme], scheme).color;
  }
  return result ?? base;
}

export interface MacroSwatch {
  /** null: il predefinito. */
  id: string | null;
  /** Minuscolo, per l'etichetta "Proteine: viola". */
  name: string;
  /** Il colore che l'app usa in questo tema, già corretto. */
  color: string;
  corrected: boolean;
  selected: boolean;
}

/** I campioni di un macro nel tema: prima il predefinito, poi le tinte, con la scelta segnata. */
export function macroSwatches(
  scheme: Scheme,
  macro: MacroToken,
  choice: MacroColorChoice,
): MacroSwatch[] {
  const selectedId = findTint(macro, choice[macro])?.id ?? null;
  const fallback = readableMacroColor(colors[scheme][macro], scheme);
  return [
    { id: null, name: MACRO_DEFAULT_NAMES[macro], ...fallback, selected: selectedId === null },
    ...MACRO_PALETTES[macro].map((t) => ({
      id: t.id,
      name: t.name.toLowerCase(),
      ...readableMacroColor(t[scheme], scheme),
      selected: t.id === selectedId,
    })),
  ];
}
