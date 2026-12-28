// Copies the privacy policy into the app, so it can be read offline and always in the version the
// app asks consent for (docs/privacy/consenso.md). The document stays the only source: after a
// change to docs/privacy/informativa.md run this script. src/domain/policy.test.ts fails if the
// copy and the document differ, even by one character.
//   npm run policy
import { readFileSync, writeFileSync } from 'node:fs';

const source = new URL('../../../docs/privacy/informativa.md', import.meta.url);
const target = new URL('../src/domain/policyText.ts', import.meta.url);

// One string per line of the document: a changed sentence stays readable in the diff.
const lines = readFileSync(source, 'utf8').replaceAll('\r\n', '\n').split('\n');

writeFileSync(
  target,
  `/**
 * Copia di docs/privacy/informativa.md, scritta da \`npm run policy\`: non si modifica a mano.
 * Un test (policy.test.ts) controlla che sia identica al documento.
 */
export const POLICY_TEXT = [
${lines.map((line) => `  ${JSON.stringify(line)},`).join('\n')}
].join('\\n');
`,
);
console.log(`Informativa copiata: ${lines.length} righe.`);
