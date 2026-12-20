import { describe, expect, it, vi } from 'vitest';

import {
  adminError,
  checkSecretKey,
  flowName,
  flowTags,
  otpResponse,
  pickE2eUser,
  pickEmulator,
  resetE2eAccount,
  selectFlows,
  withRetry,
} from './e2eFlows.mjs';

const FLOW = (tags) => `appId: x\nname: Flusso\ntags:\n${tags.map((t) => `  - ${t}`).join('\n')}\n---\n- launchApp\n`;

describe('pickEmulator', () => {
  const list = (...lines) => ['List of devices attached', ...lines, '', ''].join('\r\n');
  const PHONE = 'R5CT10ABCDE\tdevice';

  it("sceglie l'unico emulatore, anche con un telefono collegato", () => {
    expect(pickEmulator(list('emulator-5554\tdevice'))).toBe('emulator-5554');
    expect(pickEmulator(list(PHONE, 'emulator-5554\tdevice'))).toBe('emulator-5554');
  });

  it('non usa mai un telefono, nemmeno se è il solo collegato', () => {
    for (const phone of [PHONE, '192.168.1.20:5555\tdevice', 'adb-R5CT-x._adb-tls\tdevice']) {
      expect(() => pickEmulator(list(phone))).toThrow(/Nessun emulatore pronto/);
    }
    expect(() => pickEmulator(list())).toThrow(/Nessun emulatore pronto/);
    expect(() => pickEmulator('')).toThrow(/Nessun emulatore pronto/);
  });

  it('un emulatore offline o non autorizzato non è pronto', () => {
    expect(() => pickEmulator(list('emulator-5554\toffline'))).toThrow(/Nessun emulatore pronto/);
    const two = list('emulator-5554\tunauthorized', 'emulator-5556\tdevice');
    expect(pickEmulator(two)).toBe('emulator-5556');
  });

  it('con più emulatori chiede quale, e TARA_E2E_DEVICE lo dice', () => {
    const two = list('emulator-5554\tdevice', 'emulator-5556\tdevice');
    expect(() => pickEmulator(two)).toThrow(/emulator-5554, emulator-5556.*TARA_E2E_DEVICE/);
    expect(pickEmulator(two, ' emulator-5556 ')).toBe('emulator-5556');
    expect(() => pickEmulator(two, 'emulator-5558')).toThrow(/non è pronto/);
    expect(() => pickEmulator(list(PHONE), 'emulator-5554')).toThrow(/Emulatori pronti: nessuno/);
  });

  it('TARA_E2E_DEVICE non può essere un telefono, né altro testo', () => {
    for (const wanted of ['R5CT10ABCDE', '192.168.1.20:5555', 'emulator-5554 & calc', 'emulator-']) {
      expect(() => pickEmulator(list(PHONE, 'emulator-5554\tdevice'), wanted)).toThrow(
        /non è un emulatore/,
      );
    }
  });
});

describe('flowTags', () => {
  it("legge i tag dell'intestazione, con fine riga LF o CRLF", () => {
    expect(flowTags(FLOW(['api', 'dev']))).toEqual(['api', 'dev']);
    expect(flowTags(FLOW(['smoke']).replace(/\n/g, '\r\n'))).toEqual(['smoke']);
  });

  it('senza tag, o con un tag solo nei passi, non ne trova', () => {
    expect(flowTags('appId: x\n---\n- launchApp\n')).toEqual([]);
    expect(flowTags('appId: x\n---\ntags:\n  - api\n')).toEqual([]);
  });
});

describe('flowName', () => {
  it('accetta il nome, il file o il percorso del flusso', () => {
    expect(flowName('ricerca')).toBe('ricerca');
    expect(flowName('ricerca.yaml')).toBe('ricerca');
    expect(flowName('.maestro/ricerca.yaml')).toBe('ricerca');
    expect(flowName('.maestro\\ricerca.yaml')).toBe('ricerca');
  });
});

describe('selectFlows', () => {
  const files = [
    { file: 'catalogo.yaml', tags: ['api'] },
    { file: 'design.yaml', tags: ['design'] },
    { file: 'primo-download.yaml', tags: ['api', 'dev'] },
    { file: 'ricerca.yaml', tags: ['api'] },
  ];

  it('senza nomi prende tutti i flussi tranne quelli con un tag escluso', () => {
    expect(selectFlows(files, [], ['design', 'dev'])).toEqual({
      flows: ['catalogo.yaml', 'ricerca.yaml'],
      problems: [],
    });
  });

  it('con dei nomi prende solo quelli', () => {
    expect(selectFlows(files, ['ricerca.yaml', 'catalogo'], []).flows).toEqual([
      'catalogo.yaml',
      'ricerca.yaml',
    ]);
  });

  it('un nome che non esiste è un errore, con i nomi validi', () => {
    const { problems } = selectFlows(files, ['ricerca', 'primo_download'], []);
    expect(problems).toEqual([
      'Flusso sconosciuto: primo_download. Esistono: catalogo, design, primo-download, ricerca.',
    ]);
  });

  it('un flusso chiesto per nome ma escluso dai tag è un errore, non un salto silenzioso', () => {
    const { flows, problems } = selectFlows(files, ['primo-download'], ['dev']);
    expect(flows).toEqual([]);
    expect(problems).toEqual(['primo-download non gira qui: ha il tag dev.']);
  });

  it('nessun flusso da eseguire è un errore', () => {
    expect(selectFlows([{ file: 'design.yaml', tags: ['design'] }], [], ['design']).problems).toEqual([
      'Nessun flusso da eseguire.',
    ]);
  });
});

describe('checkSecretKey', () => {
  it('accetta una chiave sb_secret_ e toglie gli spazi ai lati', () => {
    expect(checkSecretKey(' sb_secret_AbC-12_x\r\n')).toBe('sb_secret_AbC-12_x');
  });

  it('rifiuta valori assenti o malformati senza ripeterli', () => {
    expect(checkSecretKey(undefined)).toBeNull();
    expect(checkSecretKey('')).toBeNull();
    expect(checkSecretKey('sb_secret_abc\ndef')).toBeNull();
    expect(checkSecretKey('sb_publishable_abc')).toBeNull();
    expect(checkSecretKey('eyJhbGciOi.service_role')).toBeNull();
  });
});

describe('pickE2eUser', () => {
  const users = [
    { email: 'io@example.com', email_confirmed_at: '2026-11-19T19:00:00Z' },
    { email: 'io+e2e@example.com', email_confirmed_at: '2026-11-19T19:00:00Z' },
    { email: 'nuovo+e2e@example.com', email_confirmed_at: null },
  ];

  it("senza indirizzo sceglie l'unico utente confermato con +e2e@", () => {
    expect(pickE2eUser(users)).toBe('io+e2e@example.com');
  });

  it("con l'indirizzo lo cerca tra gli utenti, senza badare alle maiuscole", () => {
    expect(pickE2eUser(users, 'IO+e2e@example.com')).toBe('io+e2e@example.com');
  });

  it('un indirizzo che non esiste è un errore: generate_link creerebbe un utente nuovo', () => {
    expect(() => pickE2eUser(users, 'io+e2e@exmaple.com')).toThrow(
      'TARA_E2E_EMAIL non corrisponde a nessun utente confermato di Supabase.',
    );
  });

  it('un utente non confermato non vale', () => {
    expect(() => pickE2eUser(users, 'nuovo+e2e@example.com')).toThrow('nessun utente confermato');
  });

  it('zero o più utenti con +e2e@ chiedono di scegliere', () => {
    expect(() => pickE2eUser([users[0]])).toThrow('Utenti confermati con "+e2e@" in Supabase: 0');
    const two = [...users, { email: 'altro+e2e@example.com', email_confirmed_at: '2026-11-19T19:00:00Z' }];
    expect(() => pickE2eUser(two)).toThrow('Utenti confermati con "+e2e@" in Supabase: 2');
  });
});

describe('otpResponse', () => {
  it('dà un codice nuovo solo sul percorso segreto', async () => {
    const fresh = async () => '123456';
    expect(await otpResponse('/segreto', '/segreto', fresh)).toEqual({ status: 200, body: '123456' });
    expect(await otpResponse('/', '/segreto', fresh)).toEqual({ status: 404, body: 'Non trovato' });
  });

  it("senza codice risponde 503, senza ripetere l'errore", async () => {
    const failing = async () => {
      throw new Error('Supabase Auth generate_link: HTTP 500');
    };
    expect(await otpResponse('/segreto', '/segreto', failing)).toEqual({
      status: 503,
      body: 'Codice monouso non ottenuto',
    });
  });
});

describe('resetE2eAccount', () => {
  const EMAIL = 'tara+e2e@example.com';

  function fakeDeps(overrides = {}) {
    const calls = [];
    const deps = {
      userExists: vi.fn(async (email) => (calls.push(['exists', email]), true)),
      createUser: vi.fn(async (email) => void calls.push(['create', email])),
      generateOtp: vi.fn(async (email) => (calls.push(['otp', email]), '123456')),
      verifyOtp: vi.fn(async (email, otp) => (calls.push(['verify', email, otp]), 'token')),
      deleteMe: vi.fn(async (token) => void calls.push(['delete', token])),
      ...overrides,
    };
    return { deps, calls };
  }

  it("cancella l'account dal server e ricrea lo stesso indirizzo", async () => {
    const { deps, calls } = fakeDeps();
    await resetE2eAccount(EMAIL, deps);
    expect(calls).toEqual([
      ['exists', EMAIL],
      ['otp', EMAIL],
      ['verify', EMAIL, '123456'],
      ['delete', 'token'],
      ['create', EMAIL],
    ]);
  });

  it("ricrea prima l'indirizzo se un reset precedente si è fermato a metà", async () => {
    const { deps, calls } = fakeDeps({ userExists: vi.fn(async () => false) });
    await resetE2eAccount(EMAIL, deps);
    expect(calls.map(([step]) => step)).toEqual(['create', 'otp', 'verify', 'delete', 'create']);
  });

  it("se il server non cancella, non ricrea niente", async () => {
    const { deps } = fakeDeps({
      deleteMe: vi.fn(async () => {
        throw new Error('DELETE /v1/me: HTTP 503');
      }),
    });
    await expect(resetE2eAccount(EMAIL, deps)).rejects.toThrow('HTTP 503');
    expect(deps.createUser).not.toHaveBeenCalled();
  });

  it("senza token non cancella niente", async () => {
    const { deps } = fakeDeps({
      verifyOtp: vi.fn(async () => {
        throw new Error('verify: HTTP 403');
      }),
    });
    await expect(resetE2eAccount(EMAIL, deps)).rejects.toThrow('HTTP 403');
    expect(deps.deleteMe).not.toHaveBeenCalled();
    expect(deps.createUser).not.toHaveBeenCalled();
  });
});

describe('adminError', () => {
  it('marca come ritentabili rete, timeout, 429 e 5xx', () => {
    expect(adminError('generate_link').retryable).toBe(true);
    for (const status of [429, 500, 502, 503, 504]) {
      expect(adminError('generate_link', status).retryable).toBe(true);
    }
  });

  it('non marca come ritentabili gli altri 4xx', () => {
    for (const status of [400, 401, 403, 404, 422]) {
      expect(adminError('generate_link', status).retryable).toBe(false);
    }
  });

  it('ha un messaggio fisso, che non contiene mai la chiave', () => {
    const key = ['sb', 'secret', 'ABC123'].join('_');
    for (const status of [undefined, 429, 503, 401]) {
      const { message } = adminError('generate_link', status);
      expect(message).not.toContain(key);
    }
    expect(adminError('generate_link', 503).message).toBe('Supabase Auth generate_link: HTTP 503');
    expect(adminError('generate_link').message).toBe(
      'Supabase Auth generate_link: richiesta non riuscita (rete?)',
    );
  });
});

describe('withRetry', () => {
  const failure = (status) => adminError('generate_link', status);

  it('al primo successo non aspetta e non ritenta', async () => {
    const sleep = vi.fn(async () => {});
    const task = vi.fn(async () => 'otp');
    expect(await withRetry(task, { sleep })).toBe('otp');
    expect(task).toHaveBeenCalledTimes(1);
    expect(sleep).not.toHaveBeenCalled();
  });

  it('ritenta con attese crescenti e poi riesce', async () => {
    const sleep = vi.fn(async () => {});
    const task = vi
      .fn()
      .mockRejectedValueOnce(failure(503))
      .mockRejectedValueOnce(failure(429))
      .mockResolvedValueOnce('otp');
    expect(await withRetry(task, { sleep })).toBe('otp');
    expect(task).toHaveBeenCalledTimes(3);
    const waits = sleep.mock.calls.map(([ms]) => ms);
    expect(waits).toHaveLength(2);
    expect(waits[1]).toBeGreaterThan(waits[0]);
  });

  it('ritenta anche dopo un errore di rete o un timeout', async () => {
    const sleep = vi.fn(async () => {});
    const task = vi.fn().mockRejectedValueOnce(failure()).mockResolvedValueOnce('otp');
    expect(await withRetry(task, { sleep })).toBe('otp');
    expect(task).toHaveBeenCalledTimes(2);
  });

  it('si ferma a 3 tentativi e dice l\'ultimo errore', async () => {
    const sleep = vi.fn(async () => {});
    const task = vi.fn(async () => {
      throw failure(502);
    });
    await expect(withRetry(task, { sleep })).rejects.toThrow('HTTP 502');
    expect(task).toHaveBeenCalledTimes(3);
    expect(sleep).toHaveBeenCalledTimes(2);
  });

  it('non ritenta gli altri 4xx né gli errori non marcati', async () => {
    for (const error of [failure(401), failure(404), new Error('Supabase Auth: nessun codice')]) {
      const sleep = vi.fn(async () => {});
      const task = vi.fn(async () => {
        throw error;
      });
      await expect(withRetry(task, { sleep })).rejects.toBe(error);
      expect(task).toHaveBeenCalledTimes(1);
      expect(sleep).not.toHaveBeenCalled();
    }
  });
});
