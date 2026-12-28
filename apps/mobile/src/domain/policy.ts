/**
 * L'informativa letta dal suo Markdown (`policyText.ts`), per mostrarla dentro Tara (RNF-09a).
 * Riconosce solo le forme che il documento usa: titoli, paragrafi, elenchi, tabelle, grassetto e
 * codice. Non cambia e non scarta parole: ciò che non riconosce resta un paragrafo, scritto
 * com'è. Lo prova `policy.test.ts`, che dal risultato ricostruisce il documento.
 */

/** Un pezzo di frase con lo stesso aspetto. */
export interface PolicyRun {
  text: string;
  style?: 'strong' | 'code';
}

export interface PolicyListItem {
  /** 0 per le voci principali, 1 per quelle dentro un'altra voce. */
  depth: number;
  /** "-", oppure il numero scritto nel documento ("1."). */
  marker: string;
  runs: PolicyRun[];
}

export type PolicyBlock =
  | { kind: 'paragraph'; runs: PolicyRun[] }
  | { kind: 'list'; items: PolicyListItem[] }
  | { kind: 'table'; header: PolicyRun[][]; rows: PolicyRun[][][] };

export interface PolicySection {
  /** Con il suo numero: "1. Titolare del trattamento". */
  title: string;
  blocks: PolicyBlock[];
}

export interface Policy {
  /** La prima riga del documento: "Versione: 2026-12-27". */
  version: string;
  /** L'avvertenza sotto la versione. */
  note: PolicyRun[];
  title: string;
  /** Ciò che viene prima della prima sezione. */
  intro: PolicyBlock[];
  sections: PolicySection[];
}

const LIST_ITEM = /^( *)(-|\d+\.) (.*)$/;

export function parsePolicy(text: string): Policy {
  // Nel documento una riga vuota separa sempre due blocchi.
  const [version = '', ...chunks] = text.trim().split(/\n{2,}/);
  const policy: Policy = { version, note: [], title: '', intro: [], sections: [] };
  for (const chunk of chunks) {
    if (chunk.startsWith('> ')) {
      policy.note.push(...parseRuns(chunk.slice(2)));
    } else if (chunk.startsWith('# ')) {
      policy.title = chunk.slice(2);
    } else if (chunk.startsWith('## ')) {
      policy.sections.push({ title: chunk.slice(3), blocks: [] });
    } else {
      (policy.sections.at(-1)?.blocks ?? policy.intro).push(parseBlock(chunk));
    }
  }
  return policy;
}

function parseBlock(chunk: string): PolicyBlock {
  const lines = chunk.split('\n');

  const items = lines.map((line) => LIST_ITEM.exec(line));
  if (items.every((item) => item !== null)) {
    return {
      kind: 'list',
      items: items.map(([, indent = '', marker = '', content = '']) => ({
        depth: indent.length / 2,
        marker,
        runs: parseRuns(content),
      })),
    };
  }

  const [header, separator, ...rows] = lines;
  if (header?.startsWith('| ') && /^[|\s:-]+$/.test(separator ?? '')) {
    return { kind: 'table', header: parseRow(header), rows: rows.map(parseRow) };
  }

  return { kind: 'paragraph', runs: parseRuns(chunk) };
}

/** "| a | b |" → le celle, senza i bordi. */
function parseRow(line: string): PolicyRun[][] {
  return line
    .replace(/^\| | \|$/g, '')
    .split(' | ')
    .map(parseRuns);
}

function parseRuns(text: string): PolicyRun[] {
  return text
    .split(/(\*\*.+?\*\*|`[^`]+`)/)
    .filter((part) => part !== '')
    .map((part): PolicyRun => {
      if (/^\*\*.+\*\*$/.test(part)) return { text: part.slice(2, -2), style: 'strong' };
      if (/^`.+`$/.test(part)) return { text: part.slice(1, -1), style: 'code' };
      return { text: part };
    });
}
