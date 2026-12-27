import { beforeEach, describe, expect, it, vi } from 'vitest';

import {
  canRetry,
  emptyFormNotice,
  parseEmptyReason,
  replacePrompt,
  resolveBarcode,
  supplementNotice,
  supplementParams,
} from './barcodeChain';
import { createFood, type PersonalFoodInput } from './foodsStore';
import type { LookupResult } from './productLookup';
import { initDatabase } from './database/schema';
import type { SqlDatabase } from './database/sql';
import { openTestDatabase } from './testing/nodeDatabase';

const USER = '0195f1a2-0000-7000-8000-000000000001';
const NOW = new Date('2026-11-21T12:30:00.000Z');
const SKYR: PersonalFoodInput = {
  name: 'Skyr',
  brand: null,
  state: 'not_applicable',
  baseUnit: 'g',
  values: { energy_kcal: 63, fat_g: 0.2, carbs_g: 4, protein_g: 11 },
};
const PRODUCT = {
  barcode: '3017620422003',
  name: 'Nutella',
  brand: 'Ferrero',
  baseUnit: 'g' as const,
  servingG: 15,
  values: { energy_kcal: 539 },
  missingMacros: [],
};

let db: SqlDatabase;
beforeEach(async () => {
  db = openTestDatabase();
  await initDatabase(db);
});

const lookup = (result: LookupResult) => vi.fn(() => Promise.resolve(result));

describe('resolveBarcode: la catena di RF-10', () => {
  it('1) un alimento personale con quel barcode: si apre la scheda, senza rete', async () => {
    const id = await createFood(db, USER, { ...SKYR, barcode: '3017620422003' }, NOW);
    const find = lookup({ kind: 'found', product: PRODUCT });
    expect(await resolveBarcode(db, USER, '3017620422003', find)).toEqual({
      kind: 'own',
      foodId: id,
    });
    expect(find).not.toHaveBeenCalled();
  });

  it("un UPC-A trova l'alimento salvato come EAN-13", async () => {
    const id = await createFood(db, USER, { ...SKYR, barcode: '0036000291452' }, NOW);
    expect(await resolveBarcode(db, USER, '036000291452', lookup({ kind: 'not_found' }))).toEqual({
      kind: 'own',
      foodId: id,
    });
  });

  it('2) altrimenti Open Food Facts, con il barcode normalizzato', async () => {
    const find = lookup({ kind: 'found', product: PRODUCT });
    expect(await resolveBarcode(db, USER, '03017620422003', find)).toEqual({
      kind: 'product',
      barcode: '3017620422003',
      product: PRODUCT,
    });
    expect(find).toHaveBeenCalledWith('3017620422003');
  });

  it('4) prodotto non trovato o rete assente: form vuoto con il barcode e il perché', async () => {
    for (const reason of ['not_found', 'unavailable', 'unauthorized'] as const) {
      expect(await resolveBarcode(db, USER, '3017620422003', lookup({ kind: reason }))).toEqual({
        kind: 'empty',
        barcode: '3017620422003',
        reason,
      });
    }
  });

  it('un codice non valido non chiama la rete', async () => {
    const find = lookup({ kind: 'not_found' });
    expect(await resolveBarcode(db, USER, '12ab', find)).toEqual({ kind: 'invalid' });
    expect(find).not.toHaveBeenCalled();
  });
});

describe('emptyFormNotice', () => {
  it('dice perché il form è vuoto', () => {
    expect(emptyFormNotice('unavailable')).toBe(
      'Ricerca del prodotto non riuscita. Riprova o inserisci i valori dell’etichetta.',
    );
    expect(emptyFormNotice('not_found')).toMatch(/non trovato/);
    expect(emptyFormNotice('unauthorized')).toMatch(/accedi/);
  });
});

describe('ripetere la ricerca dal form', () => {
  it('solo se non è riuscita: «non trovato» è già una risposta', () => {
    expect(canRetry('unavailable')).toBe(true);
    expect(canRetry('unauthorized')).toBe(true);
    expect(canRetry('not_found')).toBe(false);
  });

  it("l'esito arriva dallo scanner: ciò che non è previsto non vale", () => {
    expect(parseEmptyReason('unavailable')).toBe('unavailable');
    expect(parseEmptyReason('unauthorized')).toBe('unauthorized');
    expect(parseEmptyReason('not_found')).toBe('not_found');
    expect(parseEmptyReason('altro')).toBeNull();
    expect(parseEmptyReason(undefined)).toBeNull();
  });

  it('prima di sostituire ciò che è scritto dice che cosa ha trovato', () => {
    expect(replacePrompt('Nutella', 'I dati inseriti')).toEqual({
      title: 'Sostituire i dati inseriti?',
      message: 'Prodotto trovato: Nutella. I dati inseriti verranno sostituiti.',
    });
    expect(replacePrompt(null, 'I dati inseriti').message).toBe(
      'Prodotto trovato. I dati inseriti verranno sostituiti.',
    );
  });
});

describe('la scheda dell’integratore dallo scanner (RF-80)', () => {
  const CODE = '3017620422003';

  it('con un nome lo riceve già scritto, con la marca', () => {
    expect(supplementParams(CODE, { kind: 'found', product: PRODUCT })).toEqual({
      nome: 'Nutella',
      marca: 'Ferrero',
    });
    const plain = { ...PRODUCT, brand: null };
    expect(supplementParams(CODE, { kind: 'found', product: plain })).toEqual({
      nome: 'Nutella',
      marca: '',
    });
  });

  it('senza un nome per quel codice lo dice, e non c’è da ritentare', () => {
    const nameless = { ...PRODUCT, name: null };
    expect(supplementParams(CODE, { kind: 'found', product: nameless })).toEqual({
      esito: 'not_found',
    });
    expect(supplementParams(CODE, { kind: 'not_found' })).toEqual({ esito: 'not_found' });
    expect(supplementNotice('not_found')).toMatch(/^Nessun nome per questo codice/);
  });

  it('se la ricerca non è riuscita porta il codice, per ripeterla', () => {
    for (const kind of ['unavailable', 'unauthorized'] as const) {
      expect(supplementParams(CODE, { kind })).toEqual({ esito: kind, codice: CODE });
      expect(supplementNotice(kind)).toMatch(/^Ricerca del prodotto non riuscita. Riprova/);
    }
  });
});
