import { describe, expect, it } from 'vitest';

import { DEFAULT_MEAL_SLOTS } from './diary';
import { EMPTY_PROFILE, type Profile } from './profile';
import {
  mealsFor,
  type ProfileForm,
  profileFromForm,
  readMeasures,
  refreshWeight,
  startProfileForm,
  weightNote,
  weightText,
  weightToSave,
} from './profileForm';

const PROFILE: Profile = {
  name: 'Marco',
  goal: 'bulk',
  sex: 'male',
  birth_year: 2000,
  height_cm: 178,
  activity: '4-5',
  done_at: '2026-12-20T10:00:00.000Z',
};

const FORM: ProfileForm = {
  name: 'Marco',
  goal: 'bulk',
  sex: 'male',
  age: '26',
  height: '178',
  weight: '80',
  activity: '4-5',
  meals: 5,
};

describe('startProfileForm', () => {
  it('la prima volta è vuoto: niente sesso né obiettivo già scelti, cinque pasti', () => {
    expect(startProfileForm(null, null, 2026)).toEqual({
      name: '',
      goal: null,
      sex: null,
      age: '',
      height: '',
      weight: '',
      activity: null,
      meals: 5,
    });
  });

  it("da rifare parte dai dati salvati, con l'età di quest'anno", () => {
    expect(startProfileForm(PROFILE, 80, 2026)).toEqual(FORM);
    expect(startProfileForm(PROFILE, 82.4, 2028)).toMatchObject({ age: '28', weight: '82,4' });
    expect(startProfileForm({ ...EMPTY_PROFILE, done_at: 'x' }, null, 2026)).toEqual(
      startProfileForm(null, null, 2026),
    );
  });
});

describe('readMeasures', () => {
  const errorsOf = (change: Partial<ProfileForm>) => readMeasures({ ...FORM, ...change }, null).errors;

  it('legge le misure, il peso con la virgola', () => {
    expect(readMeasures({ ...FORM, weight: ' 82,4 ' }, null)).toEqual({
      measures: { sex: 'male', ageYears: 26, heightCm: 178, weightKg: 82.4, activity: '4-5' },
      errors: {},
    });
    expect(readMeasures({ ...FORM, weight: '82.4' }, null).measures?.weightKg).toBe(82.4);
  });

  it('senza niente dice che cosa manca, campo per campo', () => {
    const { measures, errors } = readMeasures(startProfileForm(null, null, 2026), null);
    expect(measures).toBeNull();
    expect(errors).toEqual({
      sex: 'Scegli uno dei due: serve alla formula.',
      age: 'Scrivi la tua età in anni.',
      height: 'Scrivi l’altezza in centimetri, per esempio 178.',
      weight: 'Scrivi il peso in chili, per esempio 82,4.',
      activity: 'Scegli quanti allenamenti fai.',
    });
  });

  it('età da 18 a 100: sotto, Tara è per maggiorenni', () => {
    expect(errorsOf({ age: '18' })).toEqual({});
    expect(errorsOf({ age: '100' })).toEqual({});
    expect(errorsOf({ age: '17' })).toEqual({ age: 'Tara è solo per chi ha almeno 18 anni.' });
    expect(errorsOf({ age: '101' })).toEqual({ age: 'L’età va da 18 a 100 anni.' });
    expect(errorsOf({ age: '2000' })).toEqual({ age: 'L’età va da 18 a 100 anni.' });
    expect(errorsOf({ age: '26,5' })).toEqual({ age: 'Scrivi la tua età in anni.' });
  });

  it('altezza da 120 a 230 cm, in centimetri', () => {
    expect(errorsOf({ height: '120' })).toEqual({});
    expect(errorsOf({ height: '230' })).toEqual({});
    expect(errorsOf({ height: '119' })).toEqual({ height: 'L’altezza va da 120 a 230 cm.' });
    expect(errorsOf({ height: '231' })).toEqual({ height: 'L’altezza va da 120 a 230 cm.' });
    expect(errorsOf({ height: '1,78' })).toEqual({
      height: 'Scrivi l’altezza in centimetri, per esempio 178.',
    });
  });

  it('peso da 30 a 300 kg, con un decimale', () => {
    expect(errorsOf({ weight: '30' })).toEqual({});
    expect(errorsOf({ weight: '300' })).toEqual({});
    expect(errorsOf({ weight: '29,9' })).toEqual({ weight: 'Il peso va da 30 a 300 kg.' });
    expect(errorsOf({ weight: '300,1' })).toEqual({ weight: 'Il peso va da 30 a 300 kg.' });
    expect(errorsOf({ weight: '82,45' })).toEqual({
      weight: 'Scrivi il peso in chili, per esempio 82,4.',
    });
    expect(errorsOf({ weight: 'ottanta' })).toEqual({
      weight: 'Scrivi il peso in chili, per esempio 82,4.',
    });
  });

  it('il peso non toccato è quello della pesata, anche con più decimali', () => {
    const form = { ...FORM, weight: weightText(82.44) };
    expect(form.weight).toBe('82,4');
    expect(readMeasures(form, 82.44).measures?.weightKg).toBe(82.44);
  });
});

describe('weightToSave', () => {
  it('null se è quello della pesata recente: non si scrive niente', () => {
    expect(weightToSave({ ...FORM, weight: '80' }, 80)).toBeNull();
    expect(weightToSave({ ...FORM, weight: '80,0' }, 80)).toBeNull();
    expect(weightToSave({ ...FORM, weight: '82,4' }, 82.44)).toBeNull();
  });

  it('il peso nuovo, o il primo', () => {
    expect(weightToSave({ ...FORM, weight: '81,5' }, 80)).toBe(81.5);
    expect(weightToSave({ ...FORM, weight: '80' }, null)).toBe(80);
  });
});

describe('profileFromForm', () => {
  it("salva l'anno di nascita, non l'età, e non il peso", () => {
    const measures = readMeasures(FORM, null).measures!;
    expect(profileFromForm({ ...FORM, name: '  Marco ' }, 'bulk', measures, 2026)).toEqual({
      name: 'Marco',
      goal: 'bulk',
      sex: 'male',
      birth_year: 2000,
      height_cm: 178,
      activity: '4-5',
    });
    expect(profileFromForm({ ...FORM, name: ' ' }, 'bulk', measures, 2026).name).toBeNull();
  });
});

describe('mealsFor', () => {
  const names = (count: 3 | 4 | 5 | 6) => mealsFor(count).map((meal) => meal.name);

  it('tre, quattro, cinque (i predefiniti) e sei pasti', () => {
    expect(names(3)).toEqual(['Colazione', 'Pranzo', 'Cena']);
    expect(names(4)).toEqual(['Colazione', 'Pranzo', 'Merenda', 'Cena']);
    expect(mealsFor(5)).toEqual(DEFAULT_MEAL_SLOTS);
    expect(mealsFor(6)).toEqual([...DEFAULT_MEAL_SLOTS, { name: 'Spuntino serale', time: '22:00' }]);
  });
});

describe('weightNote', () => {
  const recent = { date: '2026-12-18', kg: 80 };

  it('dice da dove viene il peso, o che diventa la pesata di oggi', () => {
    expect(weightNote(FORM, recent)).toBe('Il peso viene dalla pesata di venerdì 18 dicembre.');
    expect(weightNote({ ...FORM, weight: '81' }, recent)).toBe(
      'Il peso diventa la pesata di oggi.',
    );
    expect(weightNote({ ...FORM, weight: '' }, null)).toBe('Il peso diventa la pesata di oggi.');
  });
});

describe('refreshWeight', () => {
  it('un peso non toccato segue la pesata arrivata, uno scritto resta', () => {
    expect(refreshWeight(FORM, 80, 81.2).weight).toBe('81,2');
    expect(refreshWeight({ ...FORM, weight: '' }, null, 81.2).weight).toBe('81,2');
    expect(refreshWeight({ ...FORM, weight: '79' }, 80, 81.2).weight).toBe('79');
  });
});
