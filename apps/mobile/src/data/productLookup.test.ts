import { afterEach, describe, expect, it, vi } from 'vitest';

import { LOOKUP_TIMEOUT_MS, lookupProduct } from './productLookup';

const BODY = {
  barcode: '3017620422003',
  name: 'Nutella',
  brand: 'Ferrero',
  base_unit: 'g',
  serving_g: 15,
  provenance: 'open_food_facts',
  values: { energy_kcal: 539, fat_g: 30.9, carbs_g: 57.5, protein_g: 6.3 },
  missing_macros: [],
};

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

const deps = (fetch: typeof globalThis.fetch, token: string | null = 'tok') => ({
  apiUrl: 'https://api.example.test/',
  getToken: () => Promise.resolve(token),
  fetch,
});

afterEach(() => vi.useRealTimers());

describe('lookupProduct (RF-10)', () => {
  it('chiede il prodotto con il token e lo restituisce', async () => {
    const fetch = vi.fn(() => Promise.resolve(json(200, BODY)));
    const result = await lookupProduct('3017620422003', deps(fetch));
    expect(result).toMatchObject({ kind: 'found', product: { name: 'Nutella', brand: 'Ferrero' } });
    const [url, init] = fetch.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('https://api.example.test/v1/products/3017620422003');
    expect((init.headers as Record<string, string>).Authorization).toBe('Bearer tok');
  });

  it('404 vuol dire prodotto non trovato', async () => {
    const result = await lookupProduct(
      '3017620422003',
      deps(() => Promise.resolve(json(404, {}))),
    );
    expect(result).toEqual({ kind: 'not_found' });
  });

  it('503, altri errori e una risposta strana vuol dire Open Food Facts non risponde', async () => {
    for (const response of [json(503, {}), json(500, {}), json(422, {}), json(200, { x: 1 })]) {
      expect(
        await lookupProduct(
          '3017620422003',
          deps(() => Promise.resolve(response)),
        ),
      ).toEqual({
        kind: 'unavailable',
      });
    }
    const html = () => Promise.resolve(new Response('<html>', { status: 200 }));
    expect(await lookupProduct('3017620422003', deps(html))).toEqual({ kind: 'unavailable' });
  });

  it('senza rete è non raggiungibile', async () => {
    const result = await lookupProduct(
      '3017620422003',
      deps(() => Promise.reject(new TypeError('offline'))),
    );
    expect(result).toEqual({ kind: 'unavailable' });
  });

  it('senza sessione o con 401 serve accedere, senza rete se manca il token', async () => {
    const fetch = vi.fn(() => Promise.resolve(json(401, {})));
    expect(await lookupProduct('3017620422003', deps(fetch, null))).toEqual({
      kind: 'unauthorized',
    });
    expect(fetch).not.toHaveBeenCalled();
    expect(await lookupProduct('3017620422003', deps(fetch))).toEqual({ kind: 'unauthorized' });
  });

  it('dopo 20 secondi smette di aspettare', async () => {
    vi.useFakeTimers();
    expect(LOOKUP_TIMEOUT_MS).toBe(20_000);
    const never = (_url: string, init?: RequestInit) =>
      new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => reject(new Error('aborted')));
      });
    const pending = lookupProduct('3017620422003', deps(never as unknown as typeof fetch));
    await vi.advanceTimersByTimeAsync(LOOKUP_TIMEOUT_MS + 1);
    expect(await pending).toEqual({ kind: 'unavailable' });
  });

  it('anche un token che non arriva rientra nel tempo massimo', async () => {
    vi.useFakeTimers();
    const fetch = vi.fn();
    const stuck = {
      apiUrl: 'https://api.test',
      getToken: () => new Promise<string | null>(() => undefined),
      fetch: fetch as unknown as typeof globalThis.fetch,
    };
    const pending = lookupProduct('3017620422003', stuck);
    await vi.advanceTimersByTimeAsync(LOOKUP_TIMEOUT_MS + 1);
    expect(await pending).toEqual({ kind: 'unavailable' });
    expect(fetch).not.toHaveBeenCalled();
  });

  it('interrotta da fuori smette di aspettare e ferma la richiesta', async () => {
    let stopped = false;
    const never = (_url: string, init?: RequestInit) =>
      new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => {
          stopped = true;
          reject(new Error('aborted'));
        });
      });
    const search = new AbortController();
    const pending = lookupProduct('3017620422003', {
      ...deps(never as unknown as typeof fetch),
      signal: search.signal,
    });
    await Promise.resolve();
    await Promise.resolve();
    search.abort();
    expect(await pending).toEqual({ kind: 'unavailable' });
    expect(stopped).toBe(true);
  });

  it('già interrotta non chiede niente', async () => {
    const fetch = vi.fn();
    const search = new AbortController();
    search.abort();
    const asked = { ...deps(fetch as unknown as typeof globalThis.fetch), signal: search.signal };
    expect(await lookupProduct('3017620422003', asked)).toEqual({ kind: 'unavailable' });
    expect(fetch).not.toHaveBeenCalled();
  });
});
