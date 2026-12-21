import { describe, expect, it } from 'vitest';

import { TRACK_KEYS, TRACKS } from '@/domain/achievements';
import { contrastRatio } from '@/domain/contrast';

import { colors, MACRO_TOKENS, type Scheme } from './colors';
import { plateDrawing, plateMark, plateSize } from './plates';
import { DRAWING_GRID } from './shapes';

const SCHEMES: Scheme[] = ['dark', 'light'];

describe('dischi dei traguardi (RF-163)', () => {
  it('crescono con la soglia, dal più piccolo della famiglia al più grande', () => {
    for (const track of TRACK_KEYS) {
      const steps = TRACKS[track].steps;
      const radii = steps.map((step) => plateDrawing({ track, step }).radius);
      expect(radii).toEqual([...radii].sort((a, b) => a - b));
      expect(new Set(radii).size).toBe(steps.length);
      expect(radii[0]).toBe(16);
      expect(radii.at(-1)).toBe(23);
      // Con il contorno restano dentro la griglia.
      for (const radius of radii) {
        expect(radius + plateMark.outline / 2).toBeLessThanOrEqual(DRAWING_GRID / 2);
      }
    }
  });

  it('ha numeri validi, e il raggiunto ha maniglie e foro che si vedono attraverso', () => {
    const { reached, hole } = plateDrawing({ track: 'diary', step: 30 });
    expect(reached).not.toMatch(/NaN|undefined/);
    // Bordo, gola (due cerchi), tre maniglie e foro: con "evenodd" si alternano.
    expect(reached.match(/M/g)).toHaveLength(7);
    expect(hole).toBeGreaterThan(0);
  });

  it('non usa i colori dei macro e si vede sui pannelli e sullo sfondo, nei due temi', () => {
    for (const token of [plateMark.reachedColor, plateMark.nextColor]) {
      expect(MACRO_TOKENS as readonly string[]).not.toContain(token);
      for (const scheme of SCHEMES) {
        for (const base of ['surface', 'background', 'raised'] as const) {
          expect(contrastRatio(colors[scheme][token], colors[scheme][base])).toBeGreaterThanOrEqual(
            4.5,
          );
        }
      }
    }
  });

  it('ha le misure sulla griglia da 4', () => {
    for (const size of Object.values(plateSize)) expect(size % 4).toBe(0);
  });
});
