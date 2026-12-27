// Generates the app icon, the splash icons and the favicon from scripts/icon/icon.svg
// (docs/design.md, "Icona e avvio"). The rasterizer is resvg, pinned and run through uvx like
// fontTools in fonts.mjs: nothing is added to the app.
//   npm run icon
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const RESVG = 'resvg-py==0.6.0';
const RENDER =
  'import sys, resvg_py; open(sys.argv[2], "wb").write(bytes(resvg_py.svg_to_bytes(svg_path=sys.argv[1], width=int(sys.argv[3]), height=int(sys.argv[3]), skip_system_fonts=True)))';

const here = dirname(fileURLToPath(import.meta.url));
const assets = join(here, '..', 'assets');
const source = readFileSync(join(here, 'icon', 'icon.svg'), 'utf8');

// Colours written in icon.svg.
const INK = '#15191C';
const RED = '#D7263D';
const GROUND = '<rect id="ground" width="96" height="96" fill="#F6F1E7"/>';

/** Replaces a piece of the drawing; stops if the source no longer has it. */
function swap(svg, from, to) {
  if (!svg.includes(from)) throw new Error(`icon.svg: manca ${from}`);
  return svg.replaceAll(from, to);
}

const mark = swap(source, GROUND, '');

// Android shows the central 72 of the 108 canvas and only a circle of 66 is always visible:
// the 96 grid becomes those 72, so the launcher icon is the same drawing as icon.png.
const adaptive = (svg) => swap(svg, 'viewBox="0 0 96 96"', 'viewBox="-24 -24 144 144"');

// One colour, black: Android tints it. The ruler stops short of the pointer, or they would merge;
// the tick next to it goes away, because it would open the end of the ruler.
let silhouette = swap(swap(mark, RED, '#000'), INK, '#000');
silhouette = swap(silhouette, 'width="28.5" height="96" fill="none"', 'width="28.5" height="96" fill="#000"');
silhouette = swap(silhouette, 'M66 27v6', '');

const IMAGES = {
  'icon.png': [source, 1024],
  'favicon.png': [source, 48],
  'android-icon-foreground.png': [adaptive(mark), 1024],
  'android-icon-background.png': [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 96 96">${GROUND}</svg>`,
    1024,
  ],
  'android-icon-monochrome.png': [adaptive(silhouette), 1024],
  // Android uses only its shape: the notification icon is always one colour.
  'notification-icon.png': [swap(silhouette, '#000', '#FFF'), 96],
  'splash-icon.png': [mark, 1024],
  // `testo` and `proteine` of the dark theme (src/theme/colors.ts).
  'splash-icon-dark.png': [swap(swap(mark, INK, '#ECEFF1'), RED, '#FF6B70'), 1024],
};

const work = mkdtempSync(join(tmpdir(), 'tara-icon-'));
try {
  for (const [name, [svg, size]] of Object.entries(IMAGES)) {
    const input = join(work, `${name}.svg`);
    writeFileSync(input, svg);
    const args = ['--from', RESVG, 'python', '-I', '-c', RENDER, input, join(assets, name), size];
    const result = spawnSync('uvx', args.map(String), { stdio: 'inherit' });
    if (result.status !== 0) throw new Error(`${name}: resvg non riuscito`);
    console.log(`${name} ${size} × ${size}`);
  }
} finally {
  rmSync(work, { recursive: true, force: true });
}
