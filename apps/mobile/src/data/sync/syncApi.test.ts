import { describe, expect, it } from 'vitest';

import { pullChanges, pushChanges, type PushBody } from './syncApi';

type Reply = (init?: RequestInit) => Promise<Response>;

function server(reply: Reply) {
  const requests: { url: string; headers: Headers; method: string; body: unknown }[] = [];
  const fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    requests.push({
      url: String(input),
      headers: new Headers(init?.headers),
      method: init?.method ?? 'GET',
      body: typeof init?.body === 'string' ? JSON.parse(init.body) : undefined,
    });
    return reply(init);
  }) as typeof globalThis.fetch;
  return { fetch, requests };
}

const json =
  (code: number, body?: unknown): Reply =>
  async () =>
    new Response(body === undefined ? null : JSON.stringify(body), { status: code });

const opts = (fetch: typeof globalThis.fetch) => ({
  apiUrl: 'http://api.test/',
  fetch,
  timeoutMs: 1000,
});

const pushBody: PushBody = {
  device_id: 'dev-1',
  schema_version: 3,
  changes: [{ table: 'food', row: { id: 'f1' } }],
};
const query = { since: 7, limit: 50, deviceId: 'dev-1', epoch: 'e1' };

const pushOk = {
  results: [
    { table: 'food', key: { id: 'f1' }, status: 'applied', reason: null, row: null },
  ],
};
const pullOk = {
  epoch: 'e1',
  changes: [{ table: 'food', row: { id: 'f1' } }],
  next: 9,
  has_more: false,
  reset: false,
};

const codes = [
  [401, 'unauthorized'],
  [410, 'gone'],
  [403, 'consent'],
  [426, 'upgrade'],
  [413, 'server'],
  [422, 'invalid'],
  [500, 'server'],
] as const;

describe('consent rows of a refused pull', () => {
  const query = { since: 7, limit: 500, deviceId: 'd', epoch: 'e' };
  const consent = { table: 'consent_record', row: { id: 'c1' } };

  it('come with the failure, and no other table ever does', async () => {
    const changes = [consent, { table: 'food', row: { id: 'f1' } }];
    const { fetch } = server(json(403, { detail: 'Consenso mancante', changes }));
    expect(await pullChanges('t', query, opts(fetch))).toEqual({
      kind: 'failed',
      reason: 'consent',
      consent: [consent],
    });
  });

  it.each([
    ['an older server', json(403, { detail: 'Consenso mancante' })],
    ['a malformed row', json(403, { changes: [consent, { table: 'consent_record' }] })],
    ['a body that is not JSON', async () => new Response('<html>', { status: 403 })],
  ])('are missing with %s, and it is still a consent failure', async (_, respond) => {
    const { fetch } = server(respond);
    const outcome = await pullChanges('t', query, opts(fetch));
    expect(outcome).toEqual({ kind: 'failed', reason: 'consent' });
  });
});

describe('pushChanges', () => {
  it('sends bearer token and json body', async () => {
    const { fetch, requests } = server(json(200, pushOk));
    const result = await pushChanges('tok', pushBody, opts(fetch));
    expect(result).toEqual({ kind: 'ok', results: pushOk.results });
    expect(requests[0]?.url).toBe('http://api.test/v1/sync/push');
    expect(requests[0]?.method).toBe('POST');
    expect(requests[0]?.headers.get('authorization')).toBe('Bearer tok');
    expect(requests[0]?.headers.get('content-type')).toBe('application/json');
    expect(requests[0]?.body).toEqual(pushBody);
  });

  it.each(codes)('maps %i to %s', async (code, reason) => {
    const { fetch } = server(json(code, { detail: 'x' }));
    expect(await pushChanges('t', pushBody, opts(fetch))).toEqual({ kind: 'failed', reason });
  });

  it('maps a network error to offline', async () => {
    const { fetch } = server(async () => {
      throw new TypeError('Network request failed');
    });
    expect(await pushChanges('t', pushBody, opts(fetch))).toEqual({
      kind: 'failed',
      reason: 'offline',
    });
  });

  it('aborts after timeoutMs', async () => {
    const { fetch } = server(
      (init) =>
        new Promise<Response>((_, reject) => {
          init?.signal?.addEventListener('abort', () => reject(new Error('aborted')));
        }),
    );
    const result = await pushChanges('t', pushBody, { ...opts(fetch), timeoutMs: 10 });
    expect(result).toEqual({ kind: 'failed', reason: 'offline' });
  });

  it('maps an abort during the body read to offline', async () => {
    const { fetch } = server(async (init) => {
      const response = new Response('{}', { status: 200 });
      response.json = () =>
        new Promise((_, reject) => {
          init?.signal?.addEventListener('abort', () => reject(new Error('aborted')));
        });
      return response;
    });
    const result = await pushChanges('t', pushBody, { ...opts(fetch), timeoutMs: 10 });
    expect(result).toEqual({ kind: 'failed', reason: 'offline' });
  });

  it('maps a 200 that is not JSON to invalid', async () => {
    const { fetch } = server(async () => new Response('<html>', { status: 200 }));
    expect(await pushChanges('t', pushBody, opts(fetch))).toEqual({
      kind: 'failed',
      reason: 'invalid',
    });
  });

  it.each([
    {},
    { results: 'x' },
    { results: [{ table: 'food', key: { id: 1 }, status: 'applied', reason: null, row: null }] },
    { results: [{ table: 'food', key: { id: 'a' }, reason: null, row: null }] },
  ])('maps a 200 with the wrong shape to invalid (%j)', async (body) => {
    const { fetch } = server(json(200, body));
    expect(await pushChanges('t', pushBody, opts(fetch))).toEqual({
      kind: 'failed',
      reason: 'invalid',
    });
  });
});

describe('pullChanges', () => {
  it('encodes the query string and sends the bearer token', async () => {
    const { fetch, requests } = server(json(200, pullOk));
    const result = await pullChanges('tok', { ...query, deviceId: 'a b&c' }, opts(fetch));
    expect(result).toEqual({ kind: 'ok', page: pullOk });
    expect(requests[0]?.url).toBe(
      'http://api.test/v1/sync/pull?since=7&device_id=a%20b%26c&limit=50&epoch=e1',
    );
    expect(requests[0]?.method).toBe('GET');
    expect(requests[0]?.headers.get('authorization')).toBe('Bearer tok');
  });

  it('keeps an empty epoch in the query string', async () => {
    const { fetch, requests } = server(json(200, pullOk));
    await pullChanges('t', { ...query, epoch: '' }, opts(fetch));
    expect(requests[0]?.url).toContain('&epoch=');
    expect(requests[0]?.url.endsWith('epoch=')).toBe(true);
  });

  it.each(codes)('maps %i to %s', async (code, reason) => {
    const { fetch } = server(json(code, { detail: 'x' }));
    expect(await pullChanges('t', query, opts(fetch))).toEqual({ kind: 'failed', reason });
  });

  it('maps a network error to offline', async () => {
    const { fetch } = server(async () => {
      throw new TypeError('Network request failed');
    });
    expect(await pullChanges('t', query, opts(fetch))).toEqual({
      kind: 'failed',
      reason: 'offline',
    });
  });

  it('aborts after timeoutMs', async () => {
    const { fetch } = server(
      (init) =>
        new Promise<Response>((_, reject) => {
          init?.signal?.addEventListener('abort', () => reject(new Error('aborted')));
        }),
    );
    expect(await pullChanges('t', query, { ...opts(fetch), timeoutMs: 10 })).toEqual({
      kind: 'failed',
      reason: 'offline',
    });
  });

  it('maps a 200 that is not JSON to invalid', async () => {
    const { fetch } = server(async () => new Response('nope', { status: 200 }));
    expect(await pullChanges('t', query, opts(fetch))).toEqual({
      kind: 'failed',
      reason: 'invalid',
    });
  });

  it.each([
    {},
    { ...pullOk, epoch: 1 },
    { ...pullOk, changes: [{ table: 'food' }] },
    { ...pullOk, next: 'x' },
    { ...pullOk, has_more: 'no' },
    { ...pullOk, reset: undefined },
    null,
  ])('maps a 200 with the wrong shape to invalid (%j)', async (body) => {
    const { fetch } = server(json(200, body));
    expect(await pullChanges('t', query, opts(fetch))).toEqual({
      kind: 'failed',
      reason: 'invalid',
    });
  });
});
