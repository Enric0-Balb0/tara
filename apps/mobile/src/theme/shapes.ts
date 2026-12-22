/** Forme dei disegni di Tara (avatar, dischi dei traguardi) come tracciati SVG. */

/** Il lato della griglia dei disegni; il centro è a metà. */
export const DRAWING_GRID = 48;

export const circle = (cx: number, cy: number, r: number): string =>
  `M${cx - r} ${cy}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0z`;

/** Un rettangolo con gli angoli tondi. */
export const box = (x: number, y: number, width: number, height: number, r: number): string =>
  `M${x + r} ${y}h${width - 2 * r}a${r} ${r} 0 0 1 ${r} ${r}v${height - 2 * r}` +
  `a${r} ${r} 0 0 1 ${-r} ${r}h${2 * r - width}a${r} ${r} 0 0 1 ${-r} ${-r}` +
  `v${2 * r - height}a${r} ${r} 0 0 1 ${r} ${-r}z`;

const polar = (angle: number, r: number): string => {
  const radians = (angle * Math.PI) / 180;
  const at = (value: number) => Number((DRAWING_GRID / 2 + value).toFixed(2));
  return `${at(r * Math.cos(radians))} ${at(r * Math.sin(radians))}`;
};

/** Una maniglia del disco: un arco spesso attorno al centro, tra due angoli. */
export const slot = (from: number, to: number, inner: number, outer: number): string =>
  `M${polar(from, outer)}A${outer} ${outer} 0 0 1 ${polar(to, outer)}` +
  `L${polar(to, inner)}A${inner} ${inner} 0 0 0 ${polar(from, inner)}z`;
