import { describe, expect, it } from 'vitest';

import { AVATARS, AVATAR_COLOR_NAMES } from '@/domain/appearance';
import { contrastRatio, deltaE76 } from '@/domain/contrast';

import { AVATAR_COLORS, AVATAR_DRAWINGS, AVATAR_INK } from './avatars';
import { colors, MACRO_TOKENS, type Scheme } from './colors';
import { macroSwatches } from './macroColors';

const SCHEMES: Scheme[] = ['dark', 'light'];
const FILLS = AVATAR_COLOR_NAMES.map(({ key }) => [key, AVATAR_COLORS[key]] as const);

describe('fondi degli avatar (RF-161)', () => {
  // Il disco porta con sé il suo fondo: il soggetto ha lo stesso contrasto nei due temi.
  it.each(FILLS)('su %s il soggetto si vede, mezza tinta compresa', (_key, { fill, shade }) => {
    expect(contrastRatio(AVATAR_INK, fill)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(shade, fill)).toBeGreaterThanOrEqual(3);
    // Le due tinte del soggetto restano distinte tra loro.
    expect(contrastRatio(AVATAR_INK, shade)).toBeGreaterThanOrEqual(2);
  });

  it.each(FILLS)(
    '%s non si confonde con nessun colore di macro, nei due temi',
    (_key, { fill }) => {
      for (const scheme of SCHEMES) {
        for (const macro of MACRO_TOKENS) {
          for (const swatch of macroSwatches(scheme, macro, {})) {
            const min = swatch.id === null ? 30 : 15;
            expect(deltaE76(fill, swatch.color), `${scheme} ${swatch.name}`).toBeGreaterThanOrEqual(
              min,
            );
          }
        }
      }
    },
  );

  it.each(FILLS)('%s si stacca dallo sfondo e dai pannelli', (_key, { fill }) => {
    for (const scheme of SCHEMES) {
      expect(deltaE76(fill, colors[scheme].background)).toBeGreaterThanOrEqual(15);
      expect(deltaE76(fill, colors[scheme].surface)).toBeGreaterThanOrEqual(15);
    }
  });

  it('sono distinti tra loro', () => {
    for (const [i, [, a]] of FILLS.entries()) {
      for (const [, b] of FILLS.slice(i + 1)) {
        expect(deltaE76(a.fill, b.fill)).toBeGreaterThanOrEqual(12);
      }
    }
  });
});

describe('disegni degli avatar', () => {
  it.each(AVATARS.map(({ key }) => key))('%s ha forme piene e numeri validi', (key) => {
    const { shapes } = AVATAR_DRAWINGS[key];
    expect(shapes.some(({ tone }) => tone === 'main')).toBe(true);
    for (const { d } of shapes) {
      expect(d).toMatch(/^M[-\d.\sa-zA-Z]+z$/);
      expect(d).not.toMatch(/NaN|undefined/);
    }
  });
});
