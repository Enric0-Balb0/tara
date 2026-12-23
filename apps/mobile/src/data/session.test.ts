import type { Session } from '@supabase/supabase-js';
import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  nextSession,
  readStoredSession,
  runSignOut,
  SignOutError,
  signOutFailure,
} from './session';

/** Sessione minima come la salva supabase-js nel localStorage. */
function session(email = 'enrico@example.com', accessToken = 'access-1'): Session {
  return {
    access_token: accessToken,
    refresh_token: 'refresh-1',
    expires_in: 3600,
    expires_at: 1_800_000_000,
    token_type: 'bearer',
    user: {
      id: 'u-1',
      email,
      app_metadata: {},
      user_metadata: {},
      aud: 'authenticated',
      created_at: '2026-11-01T10:00:00Z',
    },
  };
}

describe('readStoredSession', () => {
  it('senza niente salvato non c’è sessione', () => {
    expect(readStoredSession(null)).toBeNull();
  });

  it('legge la sessione salvata da supabase-js', () => {
    const stored = session();
    expect(readStoredSession(JSON.stringify(stored))).toEqual(stored);
  });

  it('un valore rovinato non è una sessione', () => {
    expect(readStoredSession('{non json')).toBeNull();
    expect(readStoredSession('"testo"')).toBeNull();
    expect(readStoredSession('null')).toBeNull();
  });

  it('senza token o senza utente non è una sessione', () => {
    const { access_token: _access, ...noAccess } = session();
    const { refresh_token: _refresh, ...noRefresh } = session();
    const { user: _user, ...noUser } = session();
    expect(readStoredSession(JSON.stringify(noAccess))).toBeNull();
    expect(readStoredSession(JSON.stringify(noRefresh))).toBeNull();
    expect(readStoredSession(JSON.stringify(noUser))).toBeNull();
  });
});

describe('nextSession', () => {
  it('l’accesso salva la nuova sessione', () => {
    const signedIn = session();
    expect(nextSession(null, 'SIGNED_IN', signedIn)).toBe(signedIn);
  });

  it('il rinnovo del token sostituisce la sessione', () => {
    const refreshed = session('enrico@example.com', 'access-2');
    expect(nextSession(session(), 'TOKEN_REFRESHED', refreshed)).toBe(refreshed);
  });

  it('l’uscita toglie la sessione', () => {
    expect(nextSession(session(), 'SIGNED_OUT', null)).toBeNull();
  });

  it('una sessione iniziale vuota non fa uscire chi ha una sessione salvata', () => {
    // Offline, con il token scaduto, supabase-js emette INITIAL_SESSION con null ma tiene
    // la sessione: resta dentro finché non arriva SIGNED_OUT.
    const stored = session();
    expect(nextSession(stored, 'INITIAL_SESSION', null)).toBe(stored);
  });

  it('nessun altro evento senza sessione fa uscire', () => {
    const stored = session();
    expect(nextSession(stored, 'USER_UPDATED', null)).toBe(stored);
    expect(nextSession(stored, 'TOKEN_REFRESHED', null)).toBe(stored);
  });

  it('senza sessione salvata una sessione iniziale vuota lascia fuori', () => {
    expect(nextSession(null, 'INITIAL_SESSION', null)).toBeNull();
  });
});

describe('runSignOut', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  const steps = () => {
    const calls: string[] = [];
    return {
      calls,
      wipeData: async (userId: string) => {
        calls.push(`wipe ${userId}`);
      },
      clearFiles: async () => {
        calls.push('clearFiles');
      },
      endSession: async () => {
        calls.push('signOut');
      },
    };
  };

  it('con wipe pulisce il database, poi i file condivisi, ed esce per ultimo', async () => {
    const s = steps();
    await runSignOut({ wipe: true, userId: 'u-1', ...s });
    expect(s.calls).toEqual(['wipe u-1', 'clearFiles', 'signOut']);
  });

  it('con wipe pulisce ed esce dentro la guardia della sincronizzazione', async () => {
    const guard =
      (calls: string[]) =>
      async <T,>(task: () => Promise<T>) => {
        calls.push('guard start');
        const result = await task();
        calls.push('guard end');
        return result;
      };
    const s = steps();
    await runSignOut({ wipe: true, userId: 'u-1', exclusive: guard(s.calls), ...s });
    expect(s.calls).toEqual(['guard start', 'wipe u-1', 'clearFiles', 'signOut', 'guard end']);
    // Senza pulizia non si aspetta nessun giro.
    const plain = steps();
    await runSignOut({ wipe: false, userId: 'u-1', exclusive: guard(plain.calls), ...plain });
    expect(plain.calls).toEqual(['clearFiles', 'signOut']);
  });

  it('rifiuta le scritture solo quando la sincronizzazione è ferma, e solo con wipe', async () => {
    const s = steps();
    const around =
      (name: string) =>
      async <T,>(task: () => Promise<T>) => {
        s.calls.push(`${name} start`);
        const result = await task();
        s.calls.push(`${name} end`);
        return result;
      };
    const guards = { exclusive: around('sync'), refuseWrites: around('writes') };
    await runSignOut({ wipe: true, userId: 'u-1', ...guards, ...s });
    expect(s.calls).toEqual([
      'sync start',
      'writes start',
      'wipe u-1',
      'clearFiles',
      'signOut',
      'writes end',
      'sync end',
    ]);
    s.calls.length = 0;
    await runSignOut({ wipe: false, userId: 'u-1', ...guards, ...s });
    expect(s.calls).toEqual(['clearFiles', 'signOut']);
  });

  it('senza wipe, o senza utente, toglie i file condivisi ed esce', async () => {
    const a = steps();
    await runSignOut({ wipe: false, userId: 'u-1', ...a });
    expect(a.calls).toEqual(['clearFiles', 'signOut']);
    const b = steps();
    await runSignOut({ wipe: true, userId: null, ...b });
    expect(b.calls).toEqual(['clearFiles', 'signOut']);
  });

  it('se la pulizia fallisce non esce e lo dice', async () => {
    const s = steps();
    const failure = await runSignOut({
      ...s,
      wipe: true,
      userId: 'u-1',
      wipeData: () => Promise.reject(new Error('disco')),
    }).catch((error: unknown) => error);
    expect(failure).toBeInstanceOf(SignOutError);
    expect(failure).toMatchObject({ step: 'wipe', wiped: false });
    expect(s.calls).toEqual([]);
    expect(signOutFailure(failure)).toEqual({
      title: 'Non sono riuscito a cancellare i dati',
      message: 'Non sei uscito. Riprova.',
    });
  });

  it('con wipe, se i file condivisi non si cancellano non esce: fanno parte della pulizia', async () => {
    const s = steps();
    const cause = new Error('cache');
    const failure = await runSignOut({
      ...s,
      wipe: true,
      userId: 'u-1',
      clearFiles: () => Promise.reject(cause),
    }).catch((error: unknown) => error);
    expect(failure).toBeInstanceOf(SignOutError);
    expect(failure).toMatchObject({ step: 'wipe', wiped: false, cause });
    expect(s.calls).toEqual(['wipe u-1']);
    expect(signOutFailure(failure)).toEqual({
      title: 'Non sono riuscito a cancellare i dati',
      message: 'Non sei uscito. Riprova.',
    });
  });

  it("senza wipe, un errore sui file condivisi finisce nel log e l'uscita continua", async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const cause = new Error('cache');
    // Uscita semplice, e wipe chiesto senza un utente: in nessuno dei due c'è una pulizia.
    for (const userId of ['u-1', null]) {
      const s = steps();
      await runSignOut({
        ...s,
        wipe: userId === null,
        userId,
        clearFiles: () => Promise.reject(cause),
      });
      expect(s.calls).toEqual(['signOut']);
    }
    expect(warn).toHaveBeenCalledTimes(2);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('File condivisi'), cause);
  });

  it("se la pulizia riesce e l'uscita no, dice che i dati sono già cancellati", async () => {
    const s = steps();
    const failure = await runSignOut({
      ...s,
      wipe: true,
      userId: 'u-1',
      endSession: () => Promise.reject(new Error('rete')),
    }).catch((error: unknown) => error);
    expect(failure).toMatchObject({ step: 'signOut', wiped: true });
    expect(signOutFailure(failure)).toEqual({
      title: 'Uscita non riuscita',
      message: 'I dati sono stati cancellati, ma non sono riuscito a farti uscire: riprova.',
    });
  });

  it("un'uscita semplice fallita, o un errore qualsiasi, chiede di riprovare", async () => {
    const failure = await runSignOut({
      wipe: false,
      userId: 'u-1',
      wipeData: async () => undefined,
      clearFiles: async () => undefined,
      endSession: () => Promise.reject(new Error('rete')),
    }).catch((error: unknown) => error);
    expect(signOutFailure(failure)).toEqual({
      title: 'Uscita non riuscita',
      message: 'Non sono riuscito a farti uscire: riprova.',
    });
    expect(signOutFailure(new Error('altro'))).toEqual({
      title: 'Uscita non riuscita',
      message: 'Non sono riuscito a farti uscire: riprova.',
    });
  });
});
