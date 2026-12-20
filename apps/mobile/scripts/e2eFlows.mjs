// Pure helpers of scripts/e2e.mjs, tested in e2eFlows.test.mjs: on which emulator and which
// flows to run, and the checks on the secret key and the e2e user. Messages are in Italian, like the script.

// Every flow starts the app with clearState, and a phone plugged into this PC holds real data:
// the flows run only on an emulator, always named explicitly. `adbDevices` is the output of
// `adb devices`; `wanted` is TARA_E2E_DEVICE. Returns the serial, or throws with the reason.
const EMULATOR = /^emulator-\d+$/;

export function pickEmulator(adbDevices, wanted) {
  const ready = adbDevices
    .split(/\r?\n/)
    .map((line) => line.trim().split(/\s+/))
    .filter(([serial, state]) => EMULATOR.test(serial) && state === 'device')
    .map(([serial]) => serial);
  const chosen = wanted?.trim();
  if (chosen) {
    if (!EMULATOR.test(chosen)) {
      throw new Error(
        `TARA_E2E_DEVICE vale ${chosen}, che non è un emulatore (emulator-<porta>): i flussi ` +
          "cancellano i dati dell'app, quindi su un telefono vero non girano.",
      );
    }
    if (!ready.includes(chosen)) {
      const found = ready.length > 0 ? ready.join(', ') : 'nessuno';
      throw new Error(`L'emulatore ${chosen} non è pronto. Emulatori pronti: ${found}.`);
    }
    return chosen;
  }
  if (ready.length === 0) {
    throw new Error(
      "Nessun emulatore pronto: avvialo e riprova. I flussi cancellano i dati dell'app, quindi " +
        'un telefono collegato non si usa mai.',
    );
  }
  if (ready.length > 1) {
    throw new Error(
      `Più emulatori pronti (${ready.join(', ')}): scegline uno con TARA_E2E_DEVICE.`,
    );
  }
  return ready[0];
}

// Tags listed in the flow header (the part before `---`).
export function flowTags(text) {
  const header = text.split(/^---\r?$/m)[0];
  const block = header.match(/^tags:[ \t]*\r?\n((?:[ \t]+-[ \t]*\S+[ \t]*\r?\n?)+)/m);
  return block ? [...block[1].matchAll(/-\s*(\S+)/g)].map((match) => match[1]) : [];
}

// "ricerca", "ricerca.yaml" and ".maestro/ricerca.yaml" all name the same flow.
export function flowName(arg) {
  return arg.split(/[\\/]/).pop().replace(/\.yaml$/, '');
}

// files: [{ file, tags }]. Asking for a flow that does not exist, or that a tag excludes,
// is a problem: running fewer flows than asked must never look like a green run.
export function selectFlows(files, only, excludedTags) {
  const problems = [];
  const names = files.map(({ file }) => flowName(file));
  const wanted = new Set(only.map(flowName));
  for (const name of wanted) {
    if (!names.includes(name)) {
      problems.push(`Flusso sconosciuto: ${name}. Esistono: ${[...names].sort().join(', ')}.`);
    }
  }
  const flows = [];
  for (const { file, tags } of [...files].sort((a, b) => a.file.localeCompare(b.file))) {
    const name = flowName(file);
    if (wanted.size > 0 && !wanted.has(name)) continue;
    const excluded = tags.find((tag) => excludedTags.includes(tag));
    if (excluded === undefined) flows.push(file);
    else if (wanted.size > 0) problems.push(`${name} non gira qui: ha il tag ${excluded}.`);
  }
  if (flows.length === 0 && problems.length === 0) problems.push('Nessun flusso da eseguire.');
  return { flows, problems };
}

// The key as a header value: anything but a well-formed secret key is refused before it
// reaches fetch, whose errors would repeat the value.
export function checkSecretKey(value) {
  const key = value?.trim();
  return key && /^sb_secret_[A-Za-z0-9_-]+$/.test(key) ? key : null;
}

// generate_link signs up an unknown address, so the e2e user must already exist and be
// confirmed: a typo in TARA_E2E_EMAIL must not create an account.
export function pickE2eUser(users, wanted) {
  const confirmed = users.filter((user) => user.email && user.email_confirmed_at);
  if (wanted) {
    const match = confirmed.find((user) => user.email.toLowerCase() === wanted.trim().toLowerCase());
    if (!match) throw new Error('TARA_E2E_EMAIL non corrisponde a nessun utente confermato di Supabase.');
    return match.email;
  }
  const matches = confirmed.filter((user) => user.email.includes('+e2e@'));
  if (matches.length !== 1) {
    throw new Error(
      `Utenti confermati con "+e2e@" in Supabase: ${matches.length}. Imposta TARA_E2E_EMAIL.`,
    );
  }
  return matches[0].email;
}

// A flow that signs out and back in (ripristino.yaml) needs a second one-time code midway,
// and a code requested before the flow is replaced by the next one. scripts/e2e.mjs serves
// fresh codes on 127.0.0.1 at a random path: the secret key stays in the script and only the
// code reaches Maestro. Answers { status, body } for the requested path.
export async function otpResponse(path, secretPath, freshOtp) {
  if (path !== secretPath) return { status: 404, body: 'Non trovato' };
  try {
    return { status: 200, body: await freshOtp() };
  } catch {
    return { status: 503, body: 'Codice monouso non ottenuto' };
  }
}

// Every flow starts from an empty e2e account: with sync, a fresh install restores what the
// earlier flows wrote. Only existing endpoints, no database access:
// 1. if the address is missing (an earlier reset stopped halfway), recreate it first;
// 2. a one-time code, verified for an access token of that user;
// 3. DELETE /v1/me: the server data, then the Supabase Auth user (RNF-09b);
// 4. the same address again, confirmed (admin API, works with sign-ups closed).
// `email` is the address found at the start, so a typo can never create a new account. A
// failure stops the sequence: nothing is recreated over an account that was not deleted.
export async function resetE2eAccount(email, deps) {
  if (!(await deps.userExists(email))) await deps.createUser(email);
  const token = await deps.verifyOtp(email, await deps.generateOtp(email));
  await deps.deleteMe(token);
  await deps.createUser(email);
}

// An error of a Supabase Auth admin call. `status` is undefined when there was no answer
// (network error or timeout). The message is fixed: it never repeats request details, so the
// secret key cannot end up in it. `retryable` is true for what may pass by itself: no answer,
// 429 and 5xx; every other 4xx is a mistake that repeating will not fix.
export function adminError(endpoint, status) {
  const error = new Error(
    status === undefined
      ? `Supabase Auth ${endpoint}: richiesta non riuscita (rete?)`
      : `Supabase Auth ${endpoint}: HTTP ${status}`,
  );
  error.retryable = status === undefined || status === 429 || status >= 500;
  return error;
}

// Runs `task`, at most `attempts` times, waiting `delaysMs[n]` after the n-th failure. Only an
// error marked `retryable` is retried; any other, and the last one, is thrown as it is.
// `sleep` is injected so the tests do not wait.
export async function withRetry(
  task,
  { attempts = 3, delaysMs = [1000, 2500], sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms)) } = {},
) {
  for (let attempt = 1; ; attempt++) {
    try {
      return await task();
    } catch (error) {
      if (attempt >= attempts || error?.retryable !== true) throw error;
      await sleep(delaysMs[Math.min(attempt - 1, delaysMs.length - 1)]);
    }
  }
}
