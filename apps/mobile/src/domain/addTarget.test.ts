import { describe, expect, it } from 'vitest';

import { addTarget, saveActions } from './addTarget';

const pantry = { then: 'pantry', label: 'Salva nella Dispensa' };

describe('addTarget', () => {
  it('tiene solo la destinazione, senza chiavi vuote', () => {
    const params = { slot: 's', date: '2026-12-25', plan: undefined, pasto: '', from: 'cerca' };
    expect(addTarget(params)).toEqual({ slot: 's', date: '2026-12-25' });
  });

  it('porta ogni destinazione', () => {
    const all = {
      slot: 's',
      date: '2026-12-25',
      plan: 'p',
      ricetta: '1',
      pasto: 'm',
      nomePasto: 'Pranzo veloce',
      dispensa: '1',
    };
    expect(addTarget(all)).toEqual(all);
  });
});

describe('saveActions', () => {
  it.each(['scansiona', 'cerca'])('da %s, senza un pasto, si salva anche senza registrare', (from) => {
    // Il giorno in vista in Oggi non è un pasto scelto.
    expect(saveActions({ editing: false, from, date: '2026-12-25' })).toEqual([
      pantry,
      { then: 'sheet', label: 'Aggiungi a un pasto' },
    ]);
  });

  it.each([{ slot: 's' }, { slot: 's', plan: 'p' }, { ricetta: '1' }, { pasto: 'm' }])(
    'scegliendo per una destinazione (%o) la quantità serve',
    (target) => {
      for (const from of ['cerca', 'scansiona']) {
        expect(saveActions({ editing: false, from, ...target })).toEqual([
          { then: 'sheet', label: 'Salva e continua' },
        ]);
      }
    },
  );

  it('dalla Dispensa si salva e basta', () => {
    expect(saveActions({ editing: false })).toEqual([pantry]);
    expect(saveActions({ editing: false, from: 'cerca', dispensa: '1' })).toEqual([pantry]);
  });

  it('in modifica si salvano le modifiche', () => {
    expect(saveActions({ editing: true, from: 'cerca' })).toEqual([
      { then: 'pantry', label: 'Salva le modifiche' },
    ]);
  });
});
