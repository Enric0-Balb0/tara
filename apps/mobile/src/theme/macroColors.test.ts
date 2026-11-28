import { describe, expect, it } from 'vitest';

import { contrastRatio, relativeLuminance } from '@/domain/contrast';

import { colors, MACRO_TOKENS, type MacroToken, type Scheme } from './colors';
import {
  macroSwatches,
  MACRO_DEFAULT_NAMES,
  MACRO_PALETTES,
  parseMacroColorChoice,
  readableMacroColor,
  themeColors,
} from './macroColors';

const SCHEMES: Scheme[] = ['dark', 'light'];

// Valori della tabella "Colori personalizzati" di docs/design.md: cambiano solo insieme al documento.
const EXPECTED: Record<MacroToken, [string, string, string, string][]> = {
  protein: [
    ['corallo', 'Corallo', '#FF7055', '#C2412D'],
    ['fuoco', 'Fuoco', '#FF5A5F', '#C8102E'],
    ['lampone', 'Lampone', '#FF5C8A', '#C2185B'],
    ['rosa', 'Rosa', '#FF66A3', '#B0306A'],
    ['viola', 'Viola', '#A784FF', '#6D28D9'],
    ['arancio', 'Arancio', '#FF732E', '#B94A00'],
    ['bordeaux', 'Bordeaux', '#B02A48', '#8E1B32'],
  ],
  carbs: [
    ['azzurro', 'Azzurro', '#52BFFF', '#0069A8'],
    ['cobalto', 'Cobalto', '#85ABFF', '#2449C2'],
    ['ciano', 'Ciano', '#30C2D4', '#00727F'],
    ['lavanda', 'Lavanda', '#B49BFF', '#5B3CC4'],
    ['petrolio', 'Petrolio', '#38C9B4', '#00756A'],
    ['indaco', 'Indaco', '#9CA8FF', '#3730A3'],
    ['acciaio', 'Acciaio', '#8EB4D9', '#3B5F85'],
  ],
  fat: [
    ['oro', 'Oro', '#FFD34D', '#8A6A00'],
    ['ambra', 'Ambra', '#FFB84D', '#9A5B00'],
    ['limone', 'Limone', '#F5E04A', '#C9A800'],
    ['lime', 'Lime', '#C6E85A', '#5A7300'],
    ['sabbia', 'Sabbia', '#E8C88A', '#7D6338'],
    ['pesca', 'Pesca', '#FFB98A', '#A04E1A'],
    ['crema', 'Crema', '#F2E3A0', '#7A6A2E'],
  ],
  fiber: [
    ['prato', 'Prato', '#5BD15B', '#2E7D32'],
    ['smeraldo', 'Smeraldo', '#2ECC8F', '#00795A'],
    ['salvia', 'Salvia', '#9CC49A', '#4A6B48'],
    ['oliva', 'Oliva', '#B5C24A', '#5F6B00'],
    ['pino', 'Pino', '#4FB286', '#1E6B4C'],
    ['menta', 'Menta', '#6FE3B0', '#157A5A'],
    ['erba', 'Erba', '#A6D84E', '#4D7000'],
  ],
};

/** Tutti i colori che un macro può avere in un tema, dopo la correzione. */
function reachable(scheme: Scheme, macro: MacroToken): string[] {
  return macroSwatches(scheme, macro, {}).map((swatch) => swatch.color);
}

describe('tavolozze dei macro', () => {
  it.each(MACRO_TOKENS)('%s ha le tinte del documento di design', (macro) => {
    expect(MACRO_PALETTES[macro].map((t) => [t.id, t.name, t.dark, t.light])).toEqual(
      EXPECTED[macro],
    );
  });

  it.each(MACRO_TOKENS)('%s ha da 6 a 8 tinte con id unici, oltre al predefinito', (macro) => {
    const ids = MACRO_PALETTES[macro].map((tint) => tint.id);
    expect(ids.length).toBeGreaterThanOrEqual(6);
    expect(ids.length).toBeLessThanOrEqual(8);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('il predefinito ha il nome del colore del disco', () => {
    expect(MACRO_DEFAULT_NAMES).toEqual({
      protein: 'rosso',
      carbs: 'blu',
      fat: 'giallo',
      fiber: 'verde',
    });
  });

  it.each(SCHEMES.flatMap((scheme) => MACRO_TOKENS.map((macro) => [scheme, macro] as const)))(
    'nel tema %s ogni colore di %s, corretto se serve, si legge su superficie e fondo',
    (scheme, macro) => {
      const palette = colors[scheme];
      for (const color of reachable(scheme, macro)) {
        expect(contrastRatio(color, palette.surface)).toBeGreaterThanOrEqual(4.5);
        expect(contrastRatio(color, palette.background)).toBeGreaterThanOrEqual(4.5);
        // Barre e righello: il colore si vede anche sul binario.
        expect(contrastRatio(color, palette.raised)).toBeGreaterThanOrEqual(3);
      }
    },
  );

  // Qualunque combinazione si scelga, nel tema scuro proteine, carboidrati e grassi restano
  // distinguibili per luminosità (docs/design.md, "Colori"): ogni macro ha la sua fascia.
  it('nel tema scuro le fasce di luminosità di proteine, carboidrati e grassi non si toccano', () => {
    const band = (macro: MacroToken) => reachable('dark', macro).map(relativeLuminance);
    const [protein, carbs, fat] = [band('protein'), band('carbs'), band('fat')];
    expect(Math.min(...carbs) - Math.max(...protein)).toBeGreaterThanOrEqual(0.05);
    expect(Math.min(...fat) - Math.max(...carbs)).toBeGreaterThanOrEqual(0.05);
  });
});

describe('readableMacroColor', () => {
  it('lascia com’è un colore che si legge già', () => {
    expect(readableMacroColor('#FF6B70', 'dark')).toEqual({ color: '#FF6B70', corrected: false });
  });

  it('nel tema scuro schiarisce un colore troppo scuro, fino a 4,5:1', () => {
    const result = readableMacroColor('#B02A48', 'dark');
    expect(result).toEqual({ color: '#CC7588', corrected: true });
    expect(relativeLuminance(result.color)).toBeGreaterThan(relativeLuminance('#B02A48'));
    expect(contrastRatio(result.color, colors.dark.surface)).toBeGreaterThanOrEqual(4.5);
  });

  it('nel tema chiaro scurisce un colore troppo chiaro, fino a 4,5:1 anche sul fondo', () => {
    const result = readableMacroColor('#C9A800', 'light');
    expect(result).toEqual({ color: '#836D00', corrected: true });
    expect(relativeLuminance(result.color)).toBeLessThan(relativeLuminance('#C9A800'));
    expect(contrastRatio(result.color, colors.light.background)).toBeGreaterThanOrEqual(4.5);
  });

  it('corregge un colore che passa sulla superficie ma non sul fondo', () => {
    // Sul bianco della superficie 4,8:1, sul fondo #F3F5F7 solo 4,4:1.
    const color = '#DA2A40';
    expect(contrastRatio(color, colors.light.surface)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(color, colors.light.background)).toBeLessThan(4.5);
    const result = readableMacroColor(color, 'light');
    expect(result.corrected).toBe(true);
    expect(contrastRatio(result.color, colors.light.background)).toBeGreaterThanOrEqual(4.5);
  });
});

describe('parseMacroColorChoice', () => {
  it('tiene solo le tinte che esistono nella tavolozza del macro', () => {
    expect(
      parseMacroColorChoice({ protein: 'viola', carbs: 'oro', fat: 42, fiber: 'menta', x: 'a' }),
    ).toEqual({ protein: 'viola', fiber: 'menta' });
  });

  it('senza un oggetto non sceglie niente', () => {
    for (const raw of [null, 'viola', 3, ['viola'], undefined]) {
      expect(parseMacroColorChoice(raw)).toEqual({});
    }
  });
});

describe('themeColors', () => {
  it.each(SCHEMES)('senza scelte è il tema %s così com’è', (scheme) => {
    expect(themeColors(scheme, {})).toBe(colors[scheme]);
  });

  it('sostituisce solo i macro scelti, con il valore del tema', () => {
    const dark = themeColors('dark', { protein: 'viola', fat: 'oro' });
    expect(dark).toEqual({ ...colors.dark, protein: '#A784FF', fat: '#FFD34D' });
    const light = themeColors('light', { protein: 'viola' });
    expect(light).toEqual({ ...colors.light, protein: '#6D28D9' });
  });

  it('usa il colore corretto per la leggibilità', () => {
    expect(themeColors('dark', { protein: 'bordeaux' }).protein).toBe('#CC7588');
    expect(themeColors('light', { fat: 'limone' }).fat).toBe('#836D00');
  });

  it('ignora una tinta che non esiste', () => {
    expect(themeColors('dark', { protein: 'nessuna' })).toEqual(colors.dark);
  });
});

describe('macroSwatches', () => {
  it('mette prima il predefinito, poi le tinte, e segna la scelta', () => {
    const swatches = macroSwatches('dark', 'protein', { protein: 'viola' });
    expect(swatches[0]).toEqual({
      id: null,
      name: 'rosso',
      color: '#FF6B70',
      corrected: false,
      selected: false,
    });
    expect(swatches.map((s) => s.id)).toEqual([null, ...EXPECTED.protein.map(([id]) => id)]);
    expect(swatches.filter((s) => s.selected).map((s) => s.id)).toEqual(['viola']);
  });

  it('senza scelta è selezionato il predefinito', () => {
    const swatches = macroSwatches('light', 'carbs', {});
    expect(swatches.filter((s) => s.selected).map((s) => s.id)).toEqual([null]);
    expect(swatches[0]?.color).toBe('#1A5CC8');
  });

  it('dice quali tinte sono corrette nel tema', () => {
    const corrected = (scheme: Scheme) =>
      MACRO_TOKENS.flatMap((macro) =>
        macroSwatches(scheme, macro, {})
          .filter((s) => s.corrected)
          .map((s) => `${macro}:${s.id ?? 'predefinito'}`),
      );
    expect(corrected('dark')).toEqual(['protein:bordeaux']);
    expect(corrected('light')).toEqual(['fat:limone']);
  });

  it('il nome della tinta è minuscolo, per l’etichetta «Proteine: viola»', () => {
    expect(macroSwatches('dark', 'protein', {})[5]?.name).toBe('viola');
  });
});
