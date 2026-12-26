/**
 * I segni dei traguardi (RF-163; docs/design.md, "Disco dei traguardi"): un disco da bilanciere
 * di fronte, pieno se raggiunto e solo contorno se è il prossimo, più grande a ogni soglia. Con i
 * colori del testo, mai quelli dei macro. Solo dati: li disegna `components/traguardi/PlateMark.tsx`.
 */

import { type Milestone, TRACKS } from '@/domain/achievements';

import type { ColorToken } from './colors';
import { circle, DRAWING_GRID, slot } from './shapes';

/** Il lato del segno, in dp: righe della schermata e riga di Oggi. */
export const plateSize = { row: 32, notice: 28 } as const;

export const plateMark = {
  reachedColor: 'text',
  nextColor: 'textSecondary',
  /** Lo spessore del contorno, sulla griglia dei disegni. */
  outline: 2,
} as const satisfies { reachedColor: ColorToken; nextColor: ColorToken; outline: number };

const CENTER = DRAWING_GRID / 2;
const SMALLEST = 16;
const LARGEST = 23;

export interface PlateDrawing {
  radius: number;
  /** Il disco pieno, da riempire con la regola "evenodd": gola, maniglie e foro sono vuoti. */
  reached: string;
  /** Il raggio del foro, per il contorno. */
  hole: number;
}

export function plateDrawing({ track, step }: Milestone): PlateDrawing {
  const steps: readonly number[] = TRACKS[track].steps;
  const level = steps.indexOf(step) / (steps.length - 1);
  const radius = SMALLEST + (LARGEST - SMALLEST) * level;
  const at = (share: number) => Number((radius * share).toFixed(2));
  const ring = (share: number) => circle(CENTER, CENTER, at(share));
  // Archi sottili verso il bordo: più profondi, i dischi piccoli sembrano il segno delle radiazioni.
  const handle = (middle: number) => slot(middle - 24, middle + 24, at(0.46), at(0.64));
  return {
    radius,
    reached: [
      ring(1),
      ring(0.88),
      ring(0.78),
      handle(-90),
      handle(30),
      handle(150),
      ring(0.18),
    ].join(''),
    hole: at(0.2),
  };
}
