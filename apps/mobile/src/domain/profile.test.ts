import { describe, expect, it } from 'vitest';

import {
  ageIn,
  birthYearFrom,
  EMPTY_PROFILE,
  mergeProfile,
  parseProfile,
  type Profile,
  profileSummary,
} from './profile';

const FULL: Profile = {
  name: 'Marco',
  goal: 'cut',
  sex: 'male',
  birth_year: 2000,
  height_cm: 178,
  activity: '4-5',
  done_at: '2026-12-20T10:00:00.000Z',
};

describe('parseProfile', () => {
  it('rilegge ciò che si è salvato', () => {
    expect(parseProfile(JSON.stringify(FULL))).toEqual(FULL);
  });

  it('chi ha saltato ha solo done_at: il resto manca, non vale zero', () => {
    expect(parseProfile('{"done_at":"2026-12-20T10:00:00.000Z"}')).toEqual({
      ...EMPTY_PROFILE,
      done_at: '2026-12-20T10:00:00.000Z',
    });
  });

  it.each(['', 'forse', '[]', 'null', '42', '"x"', '{"name":'])(
    'un valore illeggibile vale come assente: %j',
    (text) => {
      expect(parseProfile(text)).toBeNull();
    },
  );

  it('un profilo mai salvato è assente', () => {
    expect(parseProfile(null)).toBeNull();
  });

  it('un campo di un altro tipo, o che questa versione non conosce, manca', () => {
    expect(
      parseProfile(
        JSON.stringify({
          name: 3,
          goal: 'recomp',
          sex: 'x',
          birth_year: '2000',
          height_cm: null,
          activity: '9',
          done_at: 1,
        }),
      ),
    ).toEqual(EMPTY_PROFILE);
  });

  it('un nome vuoto manca, uno troppo lungo si accorcia', () => {
    expect(parseProfile('{"name":"  "}')?.name).toBeNull();
    expect(parseProfile(JSON.stringify({ name: 'a'.repeat(60) }))?.name).toBe('a'.repeat(40));
  });
});

describe('mergeProfile', () => {
  it('conserva i campi che questa versione non conosce', () => {
    const stored = JSON.stringify({ ...FULL, target_kg: 75, name: 'Vecchio' });
    expect(JSON.parse(mergeProfile(stored, FULL))).toEqual({ ...FULL, target_kg: 75 });
  });

  it('senza niente, o con un valore illeggibile, scrive solo i suoi', () => {
    expect(JSON.parse(mergeProfile(null, FULL))).toEqual(FULL);
    expect(JSON.parse(mergeProfile('[1]', FULL))).toEqual(FULL);
  });

  it('i campi vuoti non si scrivono', () => {
    expect(JSON.parse(mergeProfile(null, { ...EMPTY_PROFILE, done_at: 'x' }))).toEqual({
      done_at: 'x',
    });
    // Un nome tolto sparisce anche da ciò che era salvato.
    expect(JSON.parse(mergeProfile(JSON.stringify(FULL), { ...FULL, name: null }))).not.toHaveProperty(
      'name',
    );
  });
});

describe('età e anno di nascita', () => {
  it("si salva l'anno, così l'età non invecchia", () => {
    expect(birthYearFrom(26, 2026)).toBe(2000);
    expect(ageIn(2000, 2026)).toBe(26);
    expect(ageIn(2000, 2028)).toBe(28);
  });
});

describe('profileSummary', () => {
  it("dice nome e obiettivo, o a cosa serve la riga se non c'è niente", () => {
    expect(profileSummary(FULL)).toBe('Marco · Cut');
    expect(profileSummary({ ...FULL, name: null })).toBe('Cut');
    expect(profileSummary({ ...EMPTY_PROFILE, done_at: 'x' })).toBe(
      'Calcola i target dalle tue misure',
    );
    expect(profileSummary(null)).toBe('Calcola i target dalle tue misure');
  });
});
