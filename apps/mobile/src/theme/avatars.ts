/**
 * Gli avatar di Tara (RF-161; docs/design.md, "Avatar"): soggetti della palestra e della cucina
 * disegnati con forme piene, chiari come il gesso su un disco di colore spento. Uguali nei due
 * temi. Solo dati, senza React: li disegna `components/Avatar.tsx`.
 */

import type { AvatarColorId, AvatarId } from '@/domain/appearance';

/** `main` il gesso, `shade` la sua mezza tinta, `cut` il fondo che si vede attraverso. */
export type AvatarTone = 'main' | 'shade' | 'cut';

export interface AvatarShape {
  d: string;
  tone: AvatarTone;
}

export interface AvatarDrawing {
  shapes: readonly AvatarShape[];
  /** Gradi in senso orario attorno al centro. */
  rotate?: number;
}

/** Il lato della griglia dei disegni: il disco la riempie, il soggetto sta nei 34 al centro. */
export const AVATAR_GRID = 48;

/** Il gesso: i soggetti e le iniziali, su ogni fondo. */
export const AVATAR_INK = '#F6F1E7';

/**
 * I sei fondi: scuri e poco saturi, perché i colori vivi sono quelli dei macro. `shade` è la
 * mezza tinta dei soggetti su quel fondo, almeno 3:1 anche lei.
 */
export const AVATAR_COLORS: Record<AvatarColorId, { fill: string; shade: string }> = {
  ghisa: { fill: '#4A5259', shade: '#A9A9A6' },
  petrolio: { fill: '#1C525F', shade: '#94A7A6' },
  notte: { fill: '#343A5E', shade: '#9596A3' },
  prugna: { fill: '#5F3450', shade: '#AE969F' },
  cuoio: { fill: '#6A4234', shade: '#B69E92' },
  bosco: { fill: '#47503A', shade: '#A3A595' },
};

const main = (d: string): AvatarShape => ({ d, tone: 'main' });
const shade = (d: string): AvatarShape => ({ d, tone: 'shade' });
const cut = (d: string): AvatarShape => ({ d, tone: 'cut' });

const circle = (cx: number, cy: number, r: number): string =>
  `M${cx - r} ${cy}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0z`;

/** Un rettangolo con gli angoli tondi. */
const box = (x: number, y: number, width: number, height: number, r: number): string =>
  `M${x + r} ${y}h${width - 2 * r}a${r} ${r} 0 0 1 ${r} ${r}v${height - 2 * r}` +
  `a${r} ${r} 0 0 1 ${-r} ${r}h${2 * r - width}a${r} ${r} 0 0 1 ${-r} ${-r}` +
  `v${2 * r - height}a${r} ${r} 0 0 1 ${r} ${-r}z`;

const polar = (angle: number, r: number): string => {
  const radians = (angle * Math.PI) / 180;
  const at = (value: number) => Number((AVATAR_GRID / 2 + value).toFixed(2));
  return `${at(r * Math.cos(radians))} ${at(r * Math.sin(radians))}`;
};

/** Una maniglia del disco: un arco spesso attorno al centro, tra due angoli. */
const slot = (from: number, to: number, inner: number, outer: number): string =>
  `M${polar(from, outer)}A${outer} ${outer} 0 0 1 ${polar(to, outer)}` +
  `L${polar(to, inner)}A${inner} ${inner} 0 0 0 ${polar(from, inner)}z`;

export const AVATAR_DRAWINGS: Record<AvatarId, AvatarDrawing> = {
  // Il disco da bilanciere, di fronte: tre maniglie e il foro.
  disco: {
    shapes: [
      main(circle(24, 24, 17)),
      cut(circle(24, 24, 13.6)),
      main(circle(24, 24, 12.4)),
      cut(slot(-112, -68, 6.6, 10)),
      cut(slot(8, 52, 6.6, 10)),
      cut(slot(128, 172, 6.6, 10)),
      shade(circle(24, 24, 4.6)),
      cut(circle(24, 24, 2.2)),
    ],
  },
  bilanciere: {
    shapes: [
      main(box(5, 22.4, 38, 3.2, 1.4)),
      shade(box(8.4, 17, 3.8, 14, 1.4)),
      shade(box(35.8, 17, 3.8, 14, 1.4)),
      main(box(12.8, 11.5, 4.6, 25, 1.6)),
      main(box(30.6, 11.5, 4.6, 25, 1.6)),
    ],
  },
  // Esagonale e in diagonale, per non somigliare al bilanciere.
  manubrio: {
    rotate: -40,
    shapes: [
      shade(box(17, 21, 14, 6, 1)),
      main('M10.5 13.5h6l3 4v13l-3 4h-6l-3-4v-13z'),
      main('M31.5 13.5h6l3 4v13l-3 4h-6l-3-4v-13z'),
      cut('M12.6 18h1.8v12h-1.8z'),
      cut('M33.6 18h1.8v12h-1.8z'),
    ],
  },
  kettlebell: {
    shapes: [
      main('M15.4 25l-1.8-12a5 5 0 0 1 5-5.8h10.8a5 5 0 0 1 5 5.8l-1.8 12z'),
      cut('M18.9 20l-1.2-6.6a1.9 1.9 0 0 1 1.9-2.2h8.8a1.9 1.9 0 0 1 1.9 2.2l-1.2 6.6z'),
      main(
        'M24 17.5a12 12 0 0 1 8.9 20.1a3.4 3.4 0 0 1-2.5 1.2h-12.8a3.4 3.4 0 0 1-2.5-1.2a12 12 0 0 1 8.9-20.1z',
      ),
      shade(circle(24, 29.4, 5)),
    ],
  },
  // Da cucina, con la ciotola e il quadrante.
  bilancia: {
    shapes: [
      shade('M9.5 10.5h29a14.5 7.5 0 0 1-29 0z'),
      main(box(21.5, 17, 5, 5, 0.6)),
      main(
        'M17 20.5h14a4 4 0 0 1 3.9 3l2.7 11.6a2.4 2.4 0 0 1-2.3 2.9h-22.6a2.4 2.4 0 0 1-2.3-2.9l2.7-11.6a4 4 0 0 1 3.9-3z',
      ),
      cut(circle(24, 29.4, 6)),
      main('M23 29.8l3.6-4.4l1 .8l-2.6 5a1.2 1.2 0 0 1-2-1.4z'),
    ],
  },
  // Il peso con l'anello, con la T della tara.
  peso: {
    shapes: [
      shade(circle(24, 13.4, 6.2)),
      cut(circle(24, 13.4, 3)),
      main(
        'M17.2 17.5h13.6a3 3 0 0 1 2.9 2.2l4.7 15.6a3 3 0 0 1-2.9 3.9h-23a3 3 0 0 1-2.9-3.9l4.7-15.6a3 3 0 0 1 2.9-2.2z',
      ),
      cut('M18 22h12v3.4h-4.2v9.4h-3.6v-9.4h-4.2z'),
    ],
  },
  shaker: {
    rotate: 14,
    shapes: [
      shade(box(20, 4.6, 8, 7, 2)),
      main(box(14, 9.6, 20, 6.8, 2)),
      main('M15.2 17.8h17.6l-1.2 21a2.8 2.8 0 0 1-2.8 2.6h-9.6a2.8 2.8 0 0 1-2.8-2.6z'),
      cut('M26.6 22h5.95l-.12 2.1h-5.83z'),
      cut('M28.6 27h3.65l-.12 2.1h-3.53z'),
      cut('M26.6 32h5.35l-.12 2.1h-5.23z'),
    ],
  },
  fiamma: {
    shapes: [
      main(
        'M25.5 6.5c1.2 5.6 10 9.6 10 19.7a11.5 11.5 0 0 1-23 1c0-4.4 2.4-7.4 4.8-9.6c.4 2.6 1.4 4 2.9 4.8c-.4-6 1.3-11.9 5.3-15.9z',
      ),
      cut('M24.6 22.5c.6 3 4.6 4.6 4.6 8.4a5.2 5.2 0 0 1-10.4 0c0-3.6 3.6-4.8 5.8-8.4z'),
    ],
  },
  pancake: {
    shapes: [
      main(box(9, 31.2, 30, 6.6, 3.3)),
      main(box(10, 23.7, 28, 6.6, 3.3)),
      main(box(9, 16.2, 30, 6.6, 3.3)),
      // Lo sciroppo, con due colate.
      shade(
        'M14.5 15h19a2.8 2.8 0 0 1 0 5.6h-1.1v4.6a2.3 2.3 0 0 1-4.6 0v-3a1.5 1.5 0 0 0-3 0v0a1.5 1.5 0 0 1-3 0v7a2.3 2.3 0 0 1-4.6 0v-8.6h-2.7a2.8 2.8 0 0 1 0-5.6z',
      ),
      main(box(19.5, 10.4, 9, 5.4, 1.2)),
    ],
  },
  // Al tegamino: l'uovo intero si confonderebbe con l'avocado.
  uovo: {
    shapes: [
      main(
        'M22 9c5-1.5 8 1.5 10.5 4c2.5 2.4 6.5 4 7 9c.5 4.6-2.7 6.8-4.5 9.8c-2 3.4-4.2 7.2-9.5 7.4c-4.3.2-6.3-2.8-9.7-4.4c-3.6-1.7-7.5-3.3-7.8-8.2c-.3-4.3 2.8-6.3 4.7-9.3c1.9-3 4.7-7 9.3-8.3z',
      ),
      shade(circle(24.5, 23, 7.2)),
      main('M20.3 22.4a4.4 4.4 0 0 1 3.9-3.8v1.7a2.7 2.7 0 0 0-2.2 2.1z'),
    ],
  },
  banana: {
    shapes: [
      main(
        'M32.4 7.6l4.2-.8l.9 4.5c4.3 14.2-6.8 28-23.5 28.2c-3.2 0-5.3-1.3-5.5-3.3c-.2-1.7 1-2.9 3-3.5c12.2-3.7 20.6-11.6 20.9-25.1z',
      ),
      cut('M35.3 15c.8 11.2-7.6 19.6-20.5 21.3l-.3-1.6c11.7-2 19.5-9.2 19.2-19.6z'),
    ],
  },
  avocado: {
    rotate: 25,
    shapes: [
      shade(
        'M24 6.5c4.8 0 6.6 4 7.6 8.4c1 4.4 4.4 6.8 4.4 12.6a12 12 0 0 1-24 0c0-5.8 3.4-8.2 4.4-12.6c1-4.4 2.8-8.4 7.6-8.4z',
      ),
      main(
        'M24 9.3c3 0 4 2.8 4.9 6.4c1.1 4.7 4.3 6.9 4.3 11.8a9.2 9.2 0 0 1-18.4 0c0-4.9 3.2-7.1 4.3-11.8c.9-3.6 1.9-6.4 4.9-6.4z',
      ),
      cut(circle(24, 27.5, 5.2)),
    ],
  },
};
