import { describe, expect, it } from 'vitest';

import {
  applyDayTypeChanges,
  dayTypeForm,
  type DayTypeValues,
  draftAfterSave,
  NO_TARGET,
  readDayTypeForm,
} from './dayTypeForm';

const SAVED: DayTypeValues = {
  name: 'Ogni giorno',
  target: { kcal: 2790, protein_g: 160, carbs_g: 376, fat_g: 72.5 },
  waterMl: 2500,
};

describe('dayTypeForm', () => {
  it('riempie i campi con ciò che è salvato, l acqua in litri', () => {
    expect(dayTypeForm(SAVED)).toEqual({
      name: 'Ogni giorno',
      kcal: '2790',
      protein_g: '160',
      carbs_g: '376',
      fat_g: '72,5',
      water: '2,5',
    });
  });

  it('un target non impostato è un campo vuoto', () => {
    const form = dayTypeForm({ name: 'Riposo', target: NO_TARGET, waterMl: null });
    expect([form.kcal, form.protein_g, form.water]).toEqual(['', '', '']);
  });

  it('tiene ciò che si sta scrivendo; i campi non toccati seguono il salvato', () => {
    const draft = { kcal: '29' };
    expect(dayTypeForm(SAVED, draft).kcal).toBe('29');
    const changedElsewhere = { ...SAVED, waterMl: 3000 };
    expect(dayTypeForm(changedElsewhere, draft)).toMatchObject({ kcal: '29', water: '3' });
  });

  it('senza il campo del nome ignora un nome scritto e non salvato', () => {
    // Due tipi, il nome svuotato o a metà, poi l'altro tipo eliminato: il campo non c'è più.
    for (const name of ['', 'Cu']) {
      const reading = readDayTypeForm(dayTypeForm(SAVED, { name }, false), SAVED);
      expect(reading).toMatchObject({ error: null, changed: false });
      const withKcal = readDayTypeForm(dayTypeForm(SAVED, { name, kcal: '2500' }, false), SAVED);
      expect(withKcal).toMatchObject({ error: null, changed: true });
      expect(withKcal.values.name).toBe('Ogni giorno');
    }
    expect(readDayTypeForm(dayTypeForm(SAVED, { name: '' }), SAVED).error).not.toBeNull();
  });
});

describe('readDayTypeForm', () => {
  const read = (draft: Parameters<typeof dayTypeForm>[1]) =>
    readDayTypeForm(dayTypeForm(SAVED, draft), SAVED);

  it('senza modifiche non c è niente da salvare, anche riscrivendo lo stesso valore', () => {
    for (const draft of [{}, { kcal: ' 2790 ' }, { fat_g: '72.5' }, { name: 'Ogni giorno ' }]) {
      const reading = read(draft);
      expect(reading).toMatchObject({ changed: false, error: null });
      expect(reading.values).toEqual(SAVED);
    }
  });

  it('un campo svuotato toglie il target, non lo porta a zero', () => {
    const { values, changed } = read({ carbs_g: '', water: '' });
    expect(changed).toBe(true);
    expect(values.target.carbs_g).toBeNull();
    expect(values.waterMl).toBeNull();
    expect(values.target.kcal).toBe(2790);
  });

  it('vede ogni campo cambiato', () => {
    for (const draft of [
      { name: 'Cut' },
      { kcal: '2500' },
      { protein_g: '200' },
      { carbs_g: '300' },
      { fat_g: '60' },
      { water: '3' },
    ]) {
      expect(read(draft)).toMatchObject({ changed: true, error: null });
    }
  });

  it('dice cosa non va, un motivo alla volta', () => {
    expect(read({ kcal: 'tante', water: 'x', name: '' }).error).toMatch(/Inserisci solo numeri/);
    expect(read({ water: '3000', name: '' }).error).toMatch(/Inserisci l’acqua in litri/);
    const unnamed = read({ name: '  ' });
    expect(unnamed.error).toMatch(/Inserisci il nome/);
    expect(unnamed.changed).toBe(true);
    expect([...unnamed.invalid]).toEqual(['name']);
    expect([...read({ kcal: '-1', fat_g: 'x' }).invalid]).toEqual(['kcal', 'fat_g']);
  });
});

describe('applyDayTypeChanges', () => {
  it('porta solo le modifiche sui valori di adesso', () => {
    const current: DayTypeValues = {
      name: 'Base',
      target: { ...SAVED.target, kcal: 3000 },
      waterMl: 3500,
    };
    expect(applyDayTypeChanges(current, SAVED, SAVED)).toEqual(current);
    const cleared = { ...SAVED, target: { ...SAVED.target, fat_g: null }, waterMl: null };
    expect(applyDayTypeChanges(current, SAVED, cleared)).toEqual({
      name: 'Base',
      target: { ...current.target, fat_g: null },
      waterMl: null,
    });
    expect(applyDayTypeChanges(current, SAVED, { ...SAVED, name: 'Cut' }).name).toBe('Cut');
  });
});

describe('draftAfterSave', () => {
  it('toglie i campi salvati e tiene quelli riscritti mentre salvava', () => {
    const submitted = { kcal: '2800', water: '3' };
    expect(draftAfterSave(submitted, submitted)).toEqual({});
    expect(draftAfterSave({ kcal: '2850', water: '3', fat_g: '70' }, submitted)).toEqual({
      kcal: '2850',
      fat_g: '70',
    });
  });
});
