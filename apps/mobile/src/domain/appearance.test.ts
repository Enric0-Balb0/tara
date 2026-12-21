import { describe, expect, it } from 'vitest';

import {
  AVATARS,
  AVATAR_COLOR_NAMES,
  avatarName,
  DEFAULT_APPEARANCE,
  FOOD_COLUMNS,
  foodColumn,
  initials,
  isShown,
  mergeAppearance,
  parseAppearance,
  schemeFor,
  withRow,
} from './appearance';

describe('parseAppearance (RF-162)', () => {
  it('senza scelte, o con un JSON illeggibile, sono i predefiniti', () => {
    for (const text of [null, '', 'boh', '[]', 'null', '"scuro"', '{}']) {
      expect(parseAppearance(text)).toEqual(DEFAULT_APPEARANCE);
    }
  });

  it('legge le scelte salvate', () => {
    const saved = {
      avatar: 'kettlebell',
      avatar_color: 'prugna',
      theme: 'light',
      goals: 'remaining',
      hidden: ['water'],
      column: 'carbs',
    };
    expect(parseAppearance(JSON.stringify(saved))).toEqual(saved);
  });

  it('un valore sconosciuto torna al predefinito solo per quel campo', () => {
    const text = JSON.stringify({
      avatar: 'unicorno',
      avatar_color: 7,
      theme: 'amoled',
      goals: 'remaining',
      hidden: 'water',
      column: null,
    });
    expect(parseAppearance(text)).toEqual({ ...DEFAULT_APPEARANCE, goals: 'remaining' });
  });

  it('una riga nascosta che questa versione non conosce resta nell’elenco', () => {
    const { hidden } = parseAppearance('{"hidden":["fiber",3,"water"]}');
    expect(hidden).toEqual(['fiber', 'water']);
    expect(withRow(hidden, 'water', true)).toEqual(['fiber']);
  });
});

describe('mergeAppearance', () => {
  it('cambia solo i campi toccati e tiene quelli sconosciuti', () => {
    const stored = '{"theme":"amoled","achievements":false,"column":"fat"}';
    expect(JSON.parse(mergeAppearance(stored, { goals: 'remaining' }))).toEqual({
      theme: 'amoled',
      achievements: false,
      column: 'fat',
      goals: 'remaining',
    });
  });

  it('tornare alle iniziali si salva, così arriva anche agli altri telefoni', () => {
    expect(mergeAppearance('{"avatar":"uovo"}', { avatar: null })).toBe('{"avatar":null}');
  });

  it('un JSON illeggibile si sostituisce', () => {
    expect(mergeAppearance('boh', { theme: 'dark' })).toBe('{"theme":"dark"}');
  });
});

describe('righe di Oggi', () => {
  it('si nascondono e si mostrano senza doppioni', () => {
    const hidden = withRow(withRow([], 'water', false), 'water', false);
    expect(hidden).toEqual(['water']);
    expect(isShown(hidden, 'water')).toBe(false);
    expect(isShown(withRow(hidden, 'water', true), 'water')).toBe(true);
  });
});

describe('schemeFor', () => {
  it('come il telefono: il chiaro solo se lo chiede', () => {
    expect(schemeFor('system', 'light')).toBe('light');
    expect(schemeFor('system', 'dark')).toBe('dark');
    expect(schemeFor('system', null)).toBe('dark');
  });

  it('scelto a mano vince sul telefono', () => {
    expect(schemeFor('dark', 'light')).toBe('dark');
    expect(schemeFor('light', 'dark')).toBe('light');
  });
});

describe('foodColumn', () => {
  it('dà il nutriente e l’intestazione del macro scelto', () => {
    expect(FOOD_COLUMNS.map(({ key }) => foodColumn(key).code)).toEqual([
      'protein_g',
      'carbs_g',
      'fat_g',
    ]);
  });
});

describe('avatar', () => {
  it('sono dodici soggetti e sei fondi, con chiavi e nomi diversi', () => {
    for (const [options, count] of [
      [AVATARS, 12],
      [AVATAR_COLOR_NAMES, 6],
    ] as const) {
      expect(new Set(options.map(({ key }) => key)).size).toBe(count);
      expect(new Set(options.map(({ label }) => label)).size).toBe(count);
    }
  });
});

describe('avatarName', () => {
  it('dice il soggetto, o le iniziali', () => {
    expect(avatarName('kettlebell')).toBe('Kettlebell');
    expect(avatarName(null)).toBe('Iniziali');
  });
});

describe('initials', () => {
  it.each([
    ['Marco', 'M'],
    ['enrico balbo', 'EB'],
    ['  Maria  Pia De Luca ', 'ML'],
    ['élodie', 'É'],
    ["D'Angelo", 'D'],
    ['💪 Marco', 'M'],
    ['Marco 2', 'M2'],
  ])('di «%s» sono %s', (name, expected) => {
    expect(initials(name)).toBe(expected);
  });

  it('senza lettere non ce ne sono', () => {
    for (const name of [null, '', '   ', '💪', '--']) expect(initials(name)).toBeNull();
  });
});
