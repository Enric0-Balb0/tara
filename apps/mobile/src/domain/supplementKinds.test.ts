import { describe, expect, it } from 'vitest';

import {
  isFoodInstead,
  KIND_GROUPS,
  kindGroupLabel,
  kindOf,
  LABEL_VALUES,
  parseLabelAmount,
  parseLabelValues,
  searchKinds,
  SUPPLEMENT_KINDS,
} from './supplementKinds';
import { DOSE_UNITS } from './supplements';

const names = (query: string) => searchKinds(query).map((kind) => kind.name);

describe('SUPPLEMENT_KINDS', () => {
  it('ha codici e nomi unici, categorie e forme note', () => {
    const keys = SUPPLEMENT_KINDS.map((kind) => kind.key);
    expect(new Set(keys).size).toBe(keys.length);
    expect(new Set(SUPPLEMENT_KINDS.map((kind) => kind.name)).size).toBe(keys.length);
    const units = DOSE_UNITS.map((unit) => unit.key);
    for (const kind of SUPPLEMENT_KINDS) {
      expect(kind.key).toMatch(/^[a-z][a-z0-9_]*$/);
      expect(units, kind.name).toContain(kind.unit);
      expect(kindGroupLabel(kind.group), kind.name).not.toBe('');
    }
    expect(KIND_GROUPS.every(({ key }) => SUPPLEMENT_KINDS.some((k) => k.group === key))).toBe(
      true,
    );
  });

  it('non propone nessuna dose', () => {
    for (const kind of SUPPLEMENT_KINDS) {
      expect(Object.keys(kind).sort()).toEqual(['group', 'key', 'name', 'unit']);
      expect(kind.name).not.toMatch(/\d\s*(mg|g|µg|ui)\b/i);
    }
  });

  it('copre le vitamine e i minerali del regolamento 1170/2009', () => {
    expect(LABEL_VALUES.slice(0, 30)).toHaveLength(13 + 17);
    expect(new Set(LABEL_VALUES.map((value) => value.code)).size).toBe(LABEL_VALUES.length);
  });
});

describe('searchKinds', () => {
  it('cerca a inizio parola, anche nei sinonimi e senza accenti', () => {
    expect(names('magn')).toEqual([
      'Magnesio',
      'Magnesio e potassio',
      'Magnesio e vitamina B6',
      'ZMA',
    ]);
    expect(names('bcaa')).toEqual(['Aminoacidi ramificati']);
    expect(names('te verde')).toEqual(['Tè verde']);
    expect(names('l-teanina')).toEqual(['Teanina']);
    expect(names('gnesio')).toEqual([]);
    expect(names('  ')).toEqual([]);
  });

  it('non risponde a un disturbo o a un effetto: sarebbe un consiglio', () => {
    for (const query of ['cistite', 'sonno', 'occhi', 'ansia', 'dolore', 'colesterolo']) {
      expect(names(query), query).toEqual([]);
    }
  });

  it('trova il tipo dal codice', () => {
    expect(kindOf('creatine')?.name).toBe('Creatina');
    expect(kindOf(null)).toBeUndefined();
  });
});

describe('isFoodInstead', () => {
  it('riconosce ciò che ha calorie da contare', () => {
    for (const query of ['Whey isolate', 'proteine del siero', 'maltodestrine', 'barretta']) {
      expect(isFoodInstead(query), query).toBe(true);
    }
    for (const query of ['creatina', 'omega 3', ''])
      expect(isFoodInstead(query), query).toBe(false);
  });
});

describe('valori dell’etichetta', () => {
  it('rilegge ciò che si salva; illeggibile o vuoto vale assente', () => {
    const saved = { per: 2, values: { magnesium_mg: 200.5, zinc_mg: 0 } };
    expect(parseLabelValues(JSON.stringify(saved))).toEqual(saved);
    for (const text of [
      null,
      '{',
      '{"per":0,"values":{"zinc_mg":1}}',
      '{"per":1,"values":{}}',
      '{"per":1}',
    ]) {
      expect(parseLabelValues(text)).toBeNull();
    }
    expect(parseLabelValues('{"per":1,"values":{"zinc_mg":"x","iron_mg":14}}')?.values).toEqual({
      iron_mg: 14,
    });
  });

  it('legge una quantità; vuota vuol dire mancante, non zero', () => {
    expect(['', ' 2,5 ', '0', '100'].map(parseLabelAmount)).toEqual([null, 2.5, 0, 100]);
    expect(['x', '-1', '1,2345'].map(parseLabelAmount)).toEqual([undefined, undefined, undefined]);
  });
});
