import { describe, expect, it } from 'vitest';

import { describeVersion } from './appVersion';

const build = { date: '2026-12-27', commit: '9257f50', dirty: false };

describe('describeVersion', () => {
  it('dice versione, data e commit', () => {
    expect(describeVersion('0.2.1', build)).toMatchObject({
      title: 'Versione 0.2.1',
      detail: '27/12/2026 · 9257f50',
    });
  });

  it('per il lettore dello schermo scrive la data per esteso e separa le cifre del commit', () => {
    expect(describeVersion('0.2.1', build)?.spoken).toBe(
      'Versione 0.2.1, del 27 dicembre 2026, codice 9 2 5 7 f 5 0',
    );
    expect(describeVersion('0.2.1', { ...build, date: '2027-01-08' })?.spoken).toContain(
      ', dell’8 gennaio 2027,',
    );
    expect(describeVersion('0.2.1', { ...build, date: '2027-02-01' })?.spoken).toContain(
      ', del 1° febbraio 2027,',
    );
  });

  it('avvisa se il codice aveva modifiche non salvate', () => {
    const line = describeVersion('0.2.1', { ...build, dirty: true });
    expect(line?.detail).toBe('27/12/2026 · 9257f50 con modifiche');
    expect(line?.spoken).toMatch(/ f 5 0 con modifiche$/);
  });

  it('in sviluppo, senza data e commit, resta la versione', () => {
    for (const missing of [undefined, null, {}, { date: '2026-12-27' }, { ...build, date: 'ieri' }]) {
      expect(describeVersion('0.2.1', missing)).toEqual({
        title: 'Versione 0.2.1',
        detail: null,
        spoken: 'Versione 0.2.1',
      });
    }
  });

  it('senza versione non inventa un numero', () => {
    expect(describeVersion(undefined, build)).toBeNull();
  });
});
