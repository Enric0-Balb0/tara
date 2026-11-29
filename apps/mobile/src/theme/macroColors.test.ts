import { describe, expect, it } from 'vitest';

import { contrastRatio, deltaE76, relativeLuminance } from '@/domain/contrast';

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
    ['fucsia', 'Fucsia', '#F443B2', '#CF0B92'],
    ['rosa', 'Rosa', '#F370AB', '#8A0A53'],
    ['lampone', 'Lampone', '#FF3F85', '#CD1863'],
    ['bordeaux', 'Bordeaux', '#B02A48', '#8E1B32'],
    ['terracotta', 'Terracotta', '#D37162', '#BA4A3D'],
    ['arancio', 'Arancio', '#E8642F', '#C73E02'],
  ],
  carbs: [
    ['ciano', 'Ciano', '#63B9DB', '#007898'],
    ['azzurro', 'Azzurro', '#65B1E9', '#055A83'],
    ['cobalto', 'Cobalto', '#9BA8DE', '#004590'],
    ['pervinca', 'Pervinca', '#9CA3FA', '#5C5F91'],
    ['viola', 'Viola', '#BE97FC', '#513B77'],
    ['lilla', 'Lilla', '#CFA8E5', '#8D58AF'],
  ],
  fat: [
    ['pesca', 'Pesca', '#FDB67A', '#92643D'],
    ['ambra', 'Ambra', '#FEB857', '#704909'],
    ['sabbia', 'Sabbia', '#DAC38D', '#544516'],
    ['limone', 'Limone', '#F5E04A', '#C9A800'],
    ['oliva', 'Oliva', '#CCC96C', '#727132'],
    ['cedro', 'Cedro', '#E5E46B', '#4F5100'],
  ],
  fiber: [
    ['erba', 'Erba', '#6A9B25', '#4D7B03'],
    ['prato', 'Prato', '#2DA21C', '#078100'],
    ['muschio', 'Muschio', '#639A53', '#065701'],
    ['menta', 'Menta', '#7FBA86', '#43714A'],
    ['salvia', 'Salvia', '#569A7C', '#025138'],
    ['smeraldo', 'Smeraldo', '#02B9A0', '#0A7C6B'],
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

  // Sei tinte più il predefinito: sette campioni da 44 con 4 di spazio (332 dp) stanno in una
  // riga della scheda su un telefono da 412 dp.
  it.each(MACRO_TOKENS)('%s ha sei tinte con id unici, oltre al predefinito', (macro) => {
    const ids = MACRO_PALETTES[macro].map((tint) => tint.id);
    expect(ids).toHaveLength(6);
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

// Le distanze si misurano sui colori che l'app usa davvero, già corretti, in ogni tema: dentro
// una tavolozza i campioni non si confondono (ΔE76 ≥ 10), e due macro non hanno mai lo stesso
// colore, qualunque cosa si scelga (≥ 15).
describe('distanze tra le tinte', () => {
  it.each(SCHEMES)('nel tema %s le tinte di una tavolozza distano almeno 10', (scheme) => {
    for (const macro of MACRO_TOKENS) {
      const swatches = reachable(scheme, macro);
      for (const [i, a] of swatches.entries()) {
        for (const b of swatches.slice(i + 1)) {
          expect(deltaE76(a, b), `${macro} ${a} ${b}`).toBeGreaterThanOrEqual(10);
        }
      }
    }
  });

  it.each(SCHEMES)('nel tema %s le tinte di macro diversi distano almeno 15', (scheme) => {
    for (const [i, macro] of MACRO_TOKENS.entries()) {
      for (const other of MACRO_TOKENS.slice(i + 1)) {
        for (const a of reachable(scheme, macro)) {
          for (const b of reachable(scheme, other)) {
            expect(deltaE76(a, b), `${macro} ${a} ${other} ${b}`).toBeGreaterThanOrEqual(15);
          }
        }
      }
    }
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
      parseMacroColorChoice({ protein: 'fucsia', carbs: 'ambra', fat: 42, fiber: 'menta', x: 'a' }),
    ).toEqual({ protein: 'fucsia', fiber: 'menta' });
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
    const dark = themeColors('dark', { protein: 'fucsia', fat: 'ambra' });
    expect(dark).toEqual({ ...colors.dark, protein: '#F443B2', fat: '#FEB857' });
    const light = themeColors('light', { protein: 'fucsia' });
    expect(light).toEqual({ ...colors.light, protein: '#CF0B92' });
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
    const swatches = macroSwatches('dark', 'protein', { protein: 'fucsia' });
    expect(swatches[0]).toEqual({
      id: null,
      name: 'rosso',
      color: '#FF6B70',
      corrected: false,
      selected: false,
    });
    expect(swatches.map((s) => s.id)).toEqual([null, ...EXPECTED.protein.map(([id]) => id)]);
    expect(swatches.filter((s) => s.selected).map((s) => s.id)).toEqual(['fucsia']);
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

  it('il nome della tinta è minuscolo, per l’etichetta «Proteine: fucsia»', () => {
    expect(macroSwatches('dark', 'protein', {})[1]?.name).toBe('fucsia');
  });
});
