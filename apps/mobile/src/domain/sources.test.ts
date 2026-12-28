import { describe, expect, it } from 'vitest';

import {
  BLS_ATTRIBUTION,
  CIQUAL_ATTRIBUTION,
  DATA_SOURCES,
  sourceLabel,
  SOURCES_SUMMARY,
} from './sources';

describe('sourceLabel', () => {
  it('dà il nome di ogni fonte', () => {
    expect(sourceLabel('ciqual')).toBe('CIQUAL 2025 (Anses)');
    expect(sourceLabel('bls')).toBe('BLS 4.0 (Max Rubner-Institut)');
    expect(sourceLabel('usda')).toBe('USDA FoodData Central');
    expect(sourceLabel('open_food_facts')).toBe('Open Food Facts');
    expect(sourceLabel('label')).toBe('Etichetta');
    expect(sourceLabel('manual')).toBe('Inserito a mano');
    expect(sourceLabel('recipe')).toBe('Ricetta');
  });

  it('una fonte non nota non ha nome', () => {
    expect(sourceLabel(null)).toBeNull();
  });
});

describe('CIQUAL_ATTRIBUTION', () => {
  it('cita CIQUAL come chiede la licenza', () => {
    expect(CIQUAL_ATTRIBUTION).toBe(
      'Anses. 2025. Table de composition nutritionnelle des aliments Ciqual. Licence Ouverte / Etalab 2.0. Nomi tradotti in italiano da Tara.',
    );
  });
});

describe('BLS_ATTRIBUTION', () => {
  it('cita editore, opera e licenza come chiede la CC BY', () => {
    expect(BLS_ATTRIBUTION).toMatch(/Max Rubner-Institut.*BLS.*CC BY 4\.0/);
  });
});

describe('DATA_SOURCES', () => {
  it('cita ogni banca dati esterna, una volta sola', () => {
    // Le altre provenienze (etichetta, inserito a mano, ricetta) sono dell'utente.
    expect(DATA_SOURCES.map(({ source }) => source)).toEqual([
      'ciqual',
      'bls',
      'usda',
      'open_food_facts',
    ]);
    expect(SOURCES_SUMMARY).toBe('CIQUAL, BLS, USDA, Open Food Facts');
  });

  it('per Open Food Facts dà nome, licenze e link, come chiedono le sue condizioni', () => {
    const off = DATA_SOURCES.find(({ source }) => source === 'open_food_facts');
    expect(off?.citation).toContain('© Open Food Facts contributors');
    expect(off?.citation).toContain('Open Database License (ODbL)');
    expect(off?.link?.url).toMatch(/^https:\/\/world\.openfoodfacts\.org/);
  });
});
