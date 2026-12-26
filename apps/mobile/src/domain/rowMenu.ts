/**
 * Il menù che si apre sotto una riga (docs/design.md, "Menù di riga"): uno solo per schermata,
 * con un secondo livello facoltativo. Qui le regole, uguali per ogni schermata; misure e gesti
 * stanno in `components/ui/useRowMenu.ts`.
 */

export interface OpenMenu {
  /** La riga che lo ha aperto. */
  key: string;
  /** Il secondo livello, con un nome scelto dalla schermata; null al primo. */
  level: string | null;
}

/** Tocco su una riga: apre il suo menù, chiude quello aperto altrove o il suo. */
export function toggleMenu(open: OpenMenu | null, key: string): OpenMenu | null {
  return open?.key === key ? null : { key, level: null };
}

export function enterMenu(open: OpenMenu | null, level: string): OpenMenu | null {
  return open && { ...open, level };
}

/** "Indietro" e il tasto del telefono: prima il primo livello, poi chiuso. */
export function backMenu(open: OpenMenu | null): OpenMenu | null {
  return open === null || open.level === null ? null : { ...open, level: null };
}

/**
 * Dove scorrere perché riga e menù (da `top` a `bottom`, nel contenuto) si vedano per intero: solo
 * di quanto manca. Se non ci stanno si vede l'inizio.
 */
export function revealOffset(input: {
  offset: number;
  viewport: number;
  top: number;
  bottom: number;
}): number {
  const { offset, viewport, top, bottom } = input;
  const down = Math.max(offset, bottom - viewport);
  return Math.max(0, Math.min(down, top));
}

/**
 * Dove deve trovarsi la lista dopo la chiusura, quando perde `removed`: se finisce prima di dove si
 * è, il telefono salterebbe alla nuova fine; sapendolo ci si scorre. `content` va misurato con le
 * righe entrate insieme alla chiusura, altrimenti finirebbero sotto lo schermo.
 */
export function closedOffset(input: {
  offset: number;
  viewport: number;
  content: number;
  removed: number;
}): number {
  const { offset, viewport, content, removed } = input;
  return Math.max(0, Math.min(offset, content - removed - viewport));
}
