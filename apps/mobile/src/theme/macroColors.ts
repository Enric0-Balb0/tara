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

// Ogni macro ha la sua famiglia di tinte (angolo di tinta CIELAB) e, nel tema scuro, la sua
// fascia di luminosità: proteine 0,26–0,34, carboidrati 0,40–0,47, grassi da 0,55. Dentro una
// tavolozza le tinte distano almeno ΔE 10, tra macro diversi almeno 15 (vedi i test). Nel tema
// chiaro i colori devono essere scuri (luminosità ≤ 0,16 per 4,5:1 sul fondo): lì i macro si
// distinguono per tinta, non per luminosità.
export const MACRO_PALETTES: Record<MacroToken, readonly MacroTint[]> = {
  // Rossi, rosa e aranci.
  protein: [
    tint('fucsia', 'Fucsia', '#F443B2', '#CF0B92'),
    tint('rosa', 'Rosa', '#F370AB', '#8A0A53'),
    tint('lampone', 'Lampone', '#FF3F85', '#CD1863'),
    // Troppo scuro nel tema scuro: si schiarisce, e la schermata lo dice.
    tint('bordeaux', 'Bordeaux', '#B02A48', '#8E1B32'),
    tint('terracotta', 'Terracotta', '#D37162', '#BA4A3D'),
    tint('arancio', 'Arancio', '#E8642F', '#C73E02'),
  ],
  // Azzurri, blu e viola.
  carbs: [
    tint('ciano', 'Ciano', '#63B9DB', '#007898'),
    tint('azzurro', 'Azzurro', '#65B1E9', '#055A83'),
    tint('cobalto', 'Cobalto', '#9BA8DE', '#004590'),
    tint('pervinca', 'Pervinca', '#9CA3FA', '#5C5F91'),
    tint('viola', 'Viola', '#BE97FC', '#513B77'),
    tint('lilla', 'Lilla', '#CFA8E5', '#8D58AF'),
  ],
  // Gialli, ambre e ocre.
  fat: [
    tint('pesca', 'Pesca', '#FDB67A', '#92643D'),
    tint('ambra', 'Ambra', '#FEB857', '#704909'),
    tint('sabbia', 'Sabbia', '#DAC38D', '#544516'),
    // Troppo chiaro nel tema chiaro: si scurisce, e la schermata lo dice.
    tint('limone', 'Limone', '#F5E04A', '#C9A800'),
    tint('oliva', 'Oliva', '#CCC96C', '#727132'),
    tint('cedro', 'Cedro', '#E5E46B', '#4F5100'),
  ],
  // Verdi.
  fiber: [
    tint('erba', 'Erba', '#6A9B25', '#4D7B03'),
    tint('prato', 'Prato', '#2DA21C', '#078100'),
    tint('muschio', 'Muschio', '#639A53', '#065701'),
    tint('menta', 'Menta', '#7FBA86', '#43714A'),
    tint('salvia', 'Salvia', '#569A7C', '#025138'),
    tint('smeraldo', 'Smeraldo', '#02B9A0', '#0A7C6B'),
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
