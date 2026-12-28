import { readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

import { CURRENT_POLICY_VERSION } from './consent';
import { parsePolicy, type PolicyBlock, type PolicyRun } from './policy';
import { POLICY_TEXT } from './policyText';

const document = readFileSync(
  new URL('../../../../docs/privacy/informativa.md', import.meta.url),
  'utf8',
).replaceAll('\r\n', '\n');

/** Il percorso inverso di `parsePolicy`: se torna il documento, la lettura non ha perso niente. */
const runs = (items: readonly PolicyRun[]) =>
  items
    .map(({ text, style }) =>
      style === 'strong' ? `**${text}**` : style === 'code' ? `\`${text}\`` : text,
    )
    .join('');
const tableRow = (cells: readonly PolicyRun[][]) => `| ${cells.map(runs).join(' | ')} |`;

function blockLines(block: PolicyBlock): string {
  switch (block.kind) {
    case 'paragraph':
      return runs(block.runs);
    case 'list':
      return block.items
        .map((item) => `${'  '.repeat(item.depth)}${item.marker} ${runs(item.runs)}`)
        .join('\n');
    case 'table':
      return [
        tableRow(block.header),
        `|${block.header.map(() => '---|').join('')}`,
        ...block.rows.map(tableRow),
      ].join('\n');
  }
}

function toMarkdown(text: string): string {
  const policy = parsePolicy(text);
  return `${[
    policy.version,
    `> ${runs(policy.note)}`,
    `# ${policy.title}`,
    ...policy.intro.map(blockLines),
    ...policy.sections.flatMap((section) => [
      `## ${section.title}`,
      ...section.blocks.map(blockLines),
    ]),
  ].join('\n\n')}\n`;
}

describe("l'informativa dentro Tara", () => {
  it('è identica a docs/privacy/informativa.md (se no: npm run policy)', () => {
    expect(POLICY_TEXT).toBe(document);
  });

  it('ha la versione per cui si chiede il consenso', () => {
    expect(parsePolicy(POLICY_TEXT).version).toBe(`Versione: ${CURRENT_POLICY_VERSION}`);
  });

  it('si divide in blocchi senza perdere né cambiare un carattere', () => {
    expect(toMarkdown(POLICY_TEXT)).toBe(document);
  });

  it('ha le 12 sezioni numerate, nessuna vuota', () => {
    const { sections } = parsePolicy(POLICY_TEXT);
    expect(sections.map(({ title }) => title.split('.')[0])).toEqual(
      Array.from({ length: 12 }, (_, index) => String(index + 1)),
    );
    expect(sections.filter(({ blocks }) => blocks.length === 0)).toEqual([]);
  });

  // Un segno di Markdown rimasto in vista vuol dire che il documento usa una forma nuova, da
  // insegnare a `parsePolicy`: link, corsivo, un terzo livello di titoli.
  it('non mostra segni di Markdown', () => {
    const policy = parsePolicy(POLICY_TEXT);
    const cells = (block: PolicyBlock) =>
      block.kind === 'paragraph'
        ? [block.runs]
        : block.kind === 'list'
          ? block.items.map((item) => item.runs)
          : [...block.header, ...block.rows.flat()];
    const shown = [
      policy.title,
      ...[policy.note, ...[...policy.intro, ...policy.sections.flatMap((s) => s.blocks)].flatMap(cells)]
        .flat()
        .map(({ text }) => text),
    ];
    expect(shown.filter((text) => /\*|`|\]\(|^#|^>|^\s*- |\|/.test(text))).toEqual([]);
  });
});

describe('parsePolicy', () => {
  const parse = (body: string) =>
    parsePolicy(`Versione: 1\n\n> Nota\n\n# Titolo\n\n## 1. Prima\n\n${body}\n`).sections[0]?.blocks;

  it('riconosce grassetto e codice dentro una frase', () => {
    expect(parse('Il **consenso** sta in `eu-central-1`.')).toEqual([
      {
        kind: 'paragraph',
        runs: [
          { text: 'Il ' },
          { text: 'consenso', style: 'strong' },
          { text: ' sta in ' },
          { text: 'eu-central-1', style: 'code' },
          { text: '.' },
        ],
      },
    ]);
  });

  it('tiene livello e numero delle voci di un elenco', () => {
    expect(parse('- uno\n  - dentro\n- due')).toEqual([
      {
        kind: 'list',
        items: [
          { depth: 0, marker: '-', runs: [{ text: 'uno' }] },
          { depth: 1, marker: '-', runs: [{ text: 'dentro' }] },
          { depth: 0, marker: '-', runs: [{ text: 'due' }] },
        ],
      },
    ]);
    expect(parse('1. uno\n2. due')).toMatchObject([
      { kind: 'list', items: [{ marker: '1.' }, { marker: '2.' }] },
    ]);
  });

  it('legge una tabella riga per riga', () => {
    expect(parse('| Dato | Durata |\n|---|---|\n| Log | **30** giorni |')).toEqual([
      {
        kind: 'table',
        header: [[{ text: 'Dato' }], [{ text: 'Durata' }]],
        rows: [[[{ text: 'Log' }], [{ text: '30', style: 'strong' }, { text: ' giorni' }]]],
      },
    ]);
  });

  it('mostra com’è scritto ciò che non riconosce, invece di perderlo', () => {
    expect(parse('**aperto e mai chiuso')).toEqual([
      { kind: 'paragraph', runs: [{ text: '**aperto e mai chiuso' }] },
    ]);
  });
});
