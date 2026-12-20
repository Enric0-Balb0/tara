import { describe, expect, it, vi } from 'vitest';

import { REFUSE_PROMPT } from '@/domain/privacyPrompts';

import {
  CONFIRM_WORD,
  deleteAccount,
  deleteAccountFailure,
  freshAccessToken,
  isDeletionConfirmed,
  runAccountDeletion,
} from './accountDeletion';

type Reply = () => Promise<Response>;

function server(reply: Reply) {
  const requests: { url: string; headers: Headers; method: string }[] = [];
  const fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    requests.push({
      url: String(input),
      headers: new Headers(init?.headers),
      method: init?.method ?? 'GET',
    });
    return reply();
  }) as typeof globalThis.fetch;
  return { fetch, requests };
}

const status =
  (code: number, body?: unknown): Reply =>
  async () =>
    new Response(body === undefined ? null : JSON.stringify(body), {
      status: code,
    });

describe('deleteAccount', () => {
  it('chiama DELETE /v1/me con il token e dà ok su 204', async () => {
    const { fetch, requests } = server(status(204));
    const result = await deleteAccount('token-abc', {
      apiUrl: 'http://api.test/',
      fetch,
    });
    expect(result).toEqual({ kind: 'ok' });
    expect(requests).toHaveLength(1);
    expect(requests[0]?.url).toBe('http://api.test/v1/me');
    expect(requests[0]?.method).toBe('DELETE');
    expect(requests[0]?.headers.get('Authorization')).toBe('Bearer token-abc');
  });

  it('riconosce la rete assente', async () => {
    const { fetch } = server(async () => {
      throw new TypeError('Network request failed');
    });
    expect(await deleteAccount('t', { apiUrl: 'http://api.test', fetch })).toEqual({
      kind: 'failed',
      reason: 'offline',
    });
  });

  it('410: l’account era già stato eliminato dal server, vale come 204', async () => {
    const { fetch } = server(status(410, { detail: 'Account eliminato' }));
    expect(await deleteAccount('t', { apiUrl: 'http://api.test', fetch })).toEqual({ kind: 'ok' });
  });

  it('401: sessione non valida', async () => {
    const { fetch } = server(status(401, { detail: 'Token non valido' }));
    expect(await deleteAccount('t', { apiUrl: 'http://api.test', fetch })).toEqual({
      kind: 'failed',
      reason: 'unauthorized',
    });
  });

  it('503 "Cancellazione non configurata": il server non ha la chiave', async () => {
    const { fetch } = server(status(503, { detail: 'Cancellazione non configurata' }));
    expect(await deleteAccount('t', { apiUrl: 'http://api.test', fetch })).toEqual({
      kind: 'failed',
      reason: 'not_configured',
    });
  });

  it('503 con un altro dettaglio, o un corpo illeggibile: errore del server, da riprovare', async () => {
    const other = server(status(503, { detail: 'Servizio di accesso non raggiungibile' }));
    expect(
      await deleteAccount('t', {
        apiUrl: 'http://api.test',
        fetch: other.fetch,
      }),
    ).toEqual({
      kind: 'failed',
      reason: 'server',
    });
    const garbled = server(async () => new Response('<html>', { status: 503 }));
    expect(
      await deleteAccount('t', {
        apiUrl: 'http://api.test',
        fetch: garbled.fetch,
      }),
    ).toEqual({
      kind: 'failed',
      reason: 'server',
    });
  });

  it('un 200 non vale come cancellazione: solo 204', async () => {
    const { fetch } = server(status(200, {}));
    expect(await deleteAccount('t', { apiUrl: 'http://api.test', fetch })).toEqual({
      kind: 'failed',
      reason: 'server',
    });
  });
});

describe('runAccountDeletion', () => {
  it('su 204 pulisce il telefono ed esce', async () => {
    const wipeAndSignOut = vi.fn(async () => {});
    const outcome = await runAccountDeletion({
      remove: async () => ({ kind: 'ok' }),
      wipeAndSignOut,
    });
    expect(outcome).toEqual({ kind: 'deleted' });
    expect(wipeAndSignOut).toHaveBeenCalledOnce();
  });

  it('dopo un 410 pulisce il telefono ed esce, come dopo un 204', async () => {
    const { fetch } = server(status(410, { detail: 'Account eliminato' }));
    const wipeAndSignOut = vi.fn(async () => {});
    const outcome = await runAccountDeletion({
      remove: () => deleteAccount('t', { apiUrl: 'http://api.test', fetch }),
      wipeAndSignOut,
    });
    expect(outcome).toEqual({ kind: 'deleted' });
    expect(wipeAndSignOut).toHaveBeenCalledOnce();
  });

  it('su un errore non pulisce né esce', async () => {
    const wipeAndSignOut = vi.fn(async () => {});
    const outcome = await runAccountDeletion({
      remove: async () => ({ kind: 'failed', reason: 'server' }),
      wipeAndSignOut,
    });
    expect(outcome).toEqual({ kind: 'failed', reason: 'server' });
    expect(wipeAndSignOut).not.toHaveBeenCalled();
  });

  it('se la pulizia del telefono fallisce dopo il 204 lo dice, senza perdere l’errore', async () => {
    const cause = new Error('disk');
    const outcome = await runAccountDeletion({
      remove: async () => ({ kind: 'ok' }),
      wipeAndSignOut: async () => {
        throw cause;
      },
    });
    expect(outcome).toEqual({ kind: 'deleted_local_failed', cause });
  });
});

describe('deleteAccountFailure', () => {
  it('401: dice di uscire e rientrare', () => {
    expect(deleteAccountFailure({ kind: 'failed', reason: 'unauthorized' })).toBe(
      'Sessione scaduta: esci, rientra e riprova.',
    );
  });

  it('dice sempre che l’account non è stato eliminato', () => {
    for (const reason of ['offline', 'server'] as const) {
      expect(deleteAccountFailure({ kind: 'failed', reason })).toBe(
        'Non è stato possibile eliminare l’account, riprova.',
      );
    }
  });

  it('se il server non è configurato lo dice, perché riprovare non serve', () => {
    expect(deleteAccountFailure({ kind: 'failed', reason: 'not_configured' })).toBe(
      'Cancellazione non configurata sul server: l’account non è stato eliminato.',
    );
  });

  it('dopo il 204 con la pulizia fallita dice come finire, anche senza il Profilo', () => {
    const message = deleteAccountFailure({
      kind: 'deleted_local_failed',
      cause: new Error('x'),
    });
    expect(message).toMatch(/account è stato eliminato/);
    expect(message).toMatch(/riprova/);
    // Senza consenso il Profilo non si raggiunge: il nome del pulsante vale nei due posti.
    expect(message).not.toMatch(/Profilo/);
    const wipe = REFUSE_PROMPT.buttons.find(({ action }) => action === 'signOutAndWipe');
    expect(message).toContain(`«${wipe?.text}»`);
  });
});

describe('conferma scritta', () => {
  it('vale solo ELIMINA, ignorando spazi e maiuscole', () => {
    expect(CONFIRM_WORD).toBe('ELIMINA');
    expect(isDeletionConfirmed('ELIMINA')).toBe(true);
    expect(isDeletionConfirmed('  elimina ')).toBe(true);
    expect(isDeletionConfirmed('ELIMINAx')).toBe(false);
    expect(isDeletionConfirmed('')).toBe(false);
  });
});

describe('freshAccessToken', () => {
  it('legge il token al momento, dalla sessione che supabase-js rinnova', async () => {
    const getSession = async () => ({ data: { session: { access_token: 'nuovo' } } });
    expect(await freshAccessToken(getSession)).toBe('nuovo');
  });

  it('senza sessione o con un errore dà null', async () => {
    expect(await freshAccessToken(async () => ({ data: { session: null } }))).toBeNull();
    expect(
      await freshAccessToken(async () => {
        throw new Error('storage');
      }),
    ).toBeNull();
  });
});
