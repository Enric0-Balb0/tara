import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

/**
 * Testi salvati due volte in UTF-8: una "è" diventa una A con la tilde seguita da un simbolo.
 * È successo a nuovo-alimento.tsx e si è visto solo sul telefono. Le sequenze sono scritte con
 * gli escape, così questo file non segnala se stesso.
 */

// Windows-1252 shows bytes 0x80–0x9F as these characters; 0xA0–0xBF stay U+00A0–U+00BF.
const CONTINUATION =
  '[\\u0080-\\u00BF\\u20AC\\u201A\\u0192\\u201E\\u2026\\u2020\\u2021\\u02C6\\u2030\\u0160\\u2039' +
  '\\u0152\\u017D\\u2018\\u2019\\u201C\\u201D\\u2022\\u2013\\u2014\\u02DC\\u2122\\u0161\\u203A' +
  '\\u0153\\u017E\\u0178]';
// Lead bytes C2 and C3 take one continuation (accents, «», ·); E2 takes two (’ – … ≥ €).
// U+FFFD is what is left of a byte that was not UTF-8 at all.
const MOJIBAKE = new RegExp(
  `[\\u00C2\\u00C3]${CONTINUATION}|\\u00E2${CONTINUATION}{2}|\\uFFFD`,
  'u',
);

/** Riscrive un testo come lo ridurrebbe un salvataggio con la codifica sbagliata. */
function doubleEncoded(text: string): string {
  return new TextDecoder('windows-1252').decode(new TextEncoder().encode(text));
}

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const TEXT_FILE = /\.(ts|tsx|js|mjs|json|yaml|yml|md)$/;

function textFiles(folder: string): string[] {
  return readdirSync(`${ROOT}${folder}`, { recursive: true, encoding: 'utf8' })
    .filter((name) => TEXT_FILE.test(name))
    .map((name) => `${folder}/${name.replaceAll('\\', '/')}`);
}

function corruptedLines(file: string): string[] {
  return readFileSync(`${ROOT}${file}`, 'utf8')
    .split('\n')
    .flatMap((line, index) =>
      MOJIBAKE.test(line) ? [`${file}:${index + 1}: ${line.trim().slice(0, 80)}`] : [],
    );
}

describe('codifica dei testi', () => {
  it('riconosce i caratteri italiani e tipografici codificati due volte', () => {
    for (const char of 'àèéìòùÀÈÉ«»·°’‘“”–—…≥≈€×©') {
      expect(doubleEncoded(`prima ${char} dopo`), char).toMatch(MOJIBAKE);
    }
  });

  it('non segnala i testi scritti bene', () => {
    for (const text of [
      'Così com’è: però «più» è già così, perché no…',
      'CAFFÈ, È VERO, QUALITÀ',
      '≥ 10 g · 3 × 2 – 5 °C — 1 € ™',
      'crêpe, pâté, château, São Paulo, MAÇÃ, Âge',
    ]) {
      expect(text).not.toMatch(MOJIBAKE);
    }
  });

  it("nessun file dell'app o dei flussi Maestro ha testi corrotti", () => {
    const files = [...textFiles('src'), ...textFiles('.maestro')];
    // Se la cartella si sposta, il controllo non deve passare perché non guarda niente.
    expect(files).toContain('src/app/nuovo-alimento.tsx');
    expect(files).toContain('.maestro/ricerca.yaml');
    expect(files.flatMap(corruptedLines)).toEqual([]);
  });
});
