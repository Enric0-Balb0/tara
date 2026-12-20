// Runs the Maestro flows in .maestro/ on the running emulator, never on a phone: each flow
// clears the app data. With more than one emulator, TARA_E2E_DEVICE names it (pickEmulator).
//   npm run e2e      -> preview build (JS bundle embedded, backend online on Render)
//   npm run e2e:dev  -> development build, JS from the dev server on port 8081
//   npm run e2e:dev -- ricerca primo-download  -> only the named flows
// Flow tags: `api` needs a backend that answers, `dev` and `design` need the development
// build (the Sviluppo menu of the profile exists only with __DEV__).
// Maestro needs JDK 17+: JAVA_HOME is set for the child process only (TARA_JAVA_HOME
// or the JDK bundled with Android Studio), so a global JAVA_HOME is left untouched.
// Sign-in: the app has no test bypass. Before each flow the script asks Supabase Auth
// (admin API, secret key in TARA_E2E_SUPABASE_SECRET_KEY, never in the repo) for a fresh
// one-time code of the e2e user and passes EMAIL and OTP to Maestro: no email is sent.
// The user is TARA_E2E_EMAIL, or else the only Supabase user whose address has "+e2e@";
// either way it must already exist and be confirmed (generate_link signs up unknown users).
// A flow that signs in twice (ripristino.yaml) gets the second code from OTP_URL, a server on
// 127.0.0.1 run by this script for the duration of the flows (otpResponse in e2eFlows.mjs).
// With the backend up, the e2e account is reset before each flow (resetE2eAccount): with sync
// a fresh install would otherwise restore what the earlier flows wrote.
import { spawn, spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { join } from 'node:path';

import {
  adminError,
  checkSecretKey,
  flowTags,
  otpResponse,
  pickE2eUser,
  pickEmulator,
  resetE2eAccount,
  selectFlows,
  withRetry,
} from './e2eFlows.mjs';

const devMode = process.argv.includes('--dev');
const onlyFlows = process.argv.slice(2).filter((arg) => !arg.startsWith('--'));
const port = process.env.TARA_DEV_PORT ?? '8081';

// Polls /health until it answers or waitMs runs out (0 = a single quick attempt).
async function apiReachable(apiUrl, waitMs = 0) {
  const deadline = Date.now() + waitMs;
  for (;;) {
    try {
      const response = await fetch(`${apiUrl}/health`, { signal: AbortSignal.timeout(waitMs > 0 ? 15000 : 2000) });
      if (response.ok) return true;
    } catch {
      // Not up yet: retry until the deadline.
    }
    if (Date.now() >= deadline) return false;
    await new Promise((resolve) => setTimeout(resolve, 5000));
  }
}

// The preview build talks to the backend set in its eas.json profile: read it from
// there, so the URL keeps living only where docs/processo.md lists it.
function previewEnv() {
  const eas = JSON.parse(readFileSync(new URL('../eas.json', import.meta.url), 'utf8'));
  return eas.build?.preview?.env ?? {};
}

// A user environment variable set after this terminal was opened is not inherited yet:
// on Windows read it from the registry, so a new terminal is not needed.
function secretKey() {
  const fromEnv = process.env.TARA_E2E_SUPABASE_SECRET_KEY;
  if (fromEnv || process.platform !== 'win32') return fromEnv;
  const result = spawnSync(
    'powershell',
    ['-NoProfile', '-Command', "[Environment]::GetEnvironmentVariable('TARA_E2E_SUPABASE_SECRET_KEY','User')"],
    { encoding: 'utf8' },
  );
  return result.stdout?.trim() || undefined;
}

// Errors carry a fixed message: the ones from fetch could repeat request details.
async function authAdmin(supabaseUrl, key, path, init = {}) {
  const endpoint = path.split('?')[0];
  let response;
  try {
    response = await fetch(`${supabaseUrl}/auth/v1/admin/${path}`, {
      ...init,
      headers: { apikey: key, 'Content-Type': 'application/json' },
      signal: AbortSignal.timeout(15000),
    });
  } catch {
    throw adminError(endpoint);
  }
  if (!response.ok) throw adminError(endpoint, response.status);
  return response.json();
}

// A small project: one page of users is all of them.
async function e2eEmail(supabaseUrl, key) {
  const { users } = await authAdmin(supabaseUrl, key, 'users?per_page=1000');
  return pickE2eUser(users, process.env.TARA_E2E_EMAIL);
}

// The steps of resetE2eAccount (e2eFlows.mjs). Errors carry fixed messages, as in authAdmin.
function accountSteps(supabaseUrl, key, apiUrl) {
  return {
    async userExists(email) {
      const { users } = await authAdmin(supabaseUrl, key, 'users?per_page=1000');
      return users.some((user) => user.email?.toLowerCase() === email.toLowerCase());
    },
    async createUser(email) {
      await authAdmin(supabaseUrl, key, 'users', {
        method: 'POST',
        body: JSON.stringify({ email, email_confirm: true }),
      });
    },
    generateOtp: (email) => freshOtp(supabaseUrl, key, email),
    async verifyOtp(email, token) {
      let response;
      try {
        response = await fetch(`${supabaseUrl}/auth/v1/verify`, {
          method: 'POST',
          headers: { apikey: key, 'Content-Type': 'application/json' },
          body: JSON.stringify({ type: 'email', email, token }),
          signal: AbortSignal.timeout(15000),
        });
      } catch {
        throw new Error('Supabase Auth verify: richiesta non riuscita (rete?)');
      }
      if (!response.ok) throw new Error(`Supabase Auth verify: HTTP ${response.status}`);
      const { access_token: accessToken } = await response.json();
      if (!accessToken) throw new Error('Supabase Auth verify: nessun token');
      return accessToken;
    },
    async deleteMe(accessToken) {
      let response;
      try {
        response = await fetch(`${apiUrl}/v1/me`, {
          method: 'DELETE',
          headers: { Authorization: `Bearer ${accessToken}` },
          signal: AbortSignal.timeout(30000),
        });
      } catch {
        throw new Error('DELETE /v1/me: richiesta non riuscita (rete?)');
      }
      if (response.status !== 204) throw new Error(`DELETE /v1/me: HTTP ${response.status}`);
    },
  };
}

// One-time code of an existing user, created by the admin API without sending email. Only this
// call is retried (up to 3 attempts, network errors, timeouts, 429 and 5xx): it creates nothing
// and a new code replaces the old one. User creation, verify and DELETE /v1/me are not retried.
async function freshOtp(supabaseUrl, key, email) {
  const link = await withRetry(() =>
    authAdmin(supabaseUrl, key, 'generate_link', {
      method: 'POST',
      body: JSON.stringify({ type: 'magiclink', email }),
    }),
  );
  const otp = link.email_otp ?? link.properties?.email_otp;
  if (!otp) throw new Error('Supabase Auth non ha restituito il codice monouso');
  return otp;
}

function androidStudioJdk() {
  const candidates = [
    process.env.TARA_JAVA_HOME,
    'C:\\Program Files\\Android\\Android Studio\\jbr',
    '/Applications/Android Studio.app/Contents/jbr/Contents/Home',
    '/opt/android-studio/jbr',
  ];
  return candidates.find((dir) => dir && existsSync(join(dir, 'bin')));
}

function run(command, args, env = process.env) {
  const result = spawnSync(command, args, { stdio: 'inherit', env, shell: process.platform === 'win32' });
  if (result.error) throw result.error;
  return result.status ?? 1;
}

// Like run, without blocking the event loop: the one-time-code server below must answer while
// Maestro runs.
function runAsync(command, args, env = process.env) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { stdio: 'inherit', env, shell: process.platform === 'win32' });
    child.on('error', reject);
    child.on('exit', (code) => resolve(code ?? 1));
  });
}

const env = { ...process.env, MAESTRO_CLI_NO_ANALYTICS: '1', MAESTRO_CLI_ANALYSIS_NOTIFICATION_DISABLED: 'true' };
const jdk = androidStudioJdk();
if (jdk) env.JAVA_HOME = jdk;

// Before anything else, the account reset included: without an emulator nothing runs.
let device;
try {
  const listed = spawnSync('adb', ['devices'], { encoding: 'utf8', shell: process.platform === 'win32' });
  if (listed.error || listed.status !== 0) {
    throw new Error('adb devices non riuscito: adb è nel PATH?');
  }
  device = pickEmulator(listed.stdout, process.env.TARA_E2E_DEVICE);
} catch (error) {
  console.error(error instanceof Error ? error.message : 'Emulatore non trovato.');
  process.exit(1);
}
console.log(`Emulatore: ${device}.`);

const baseArgs = [];
const excludedTags = [];
const preview = previewEnv();
// The backend of the flows: the account reset below calls its DELETE /v1/me.
let apiUrl;
if (devMode) {
  if (run('adb', ['-s', device, 'reverse', `tcp:${port}`, `tcp:${port}`]) !== 0) {
    console.error(`adb reverse non riuscito su ${device}.`);
    process.exit(1);
  }
  baseArgs.push('-e', `DEV_SERVER_URL=http://localhost:${port}`);
  // Flows tagged api need the backend on this PC (the emulator reaches it at 10.0.2.2).
  apiUrl = process.env.TARA_API_URL ?? 'http://localhost:8000';
  if (!(await apiReachable(apiUrl))) {
    console.warn(`Backend non raggiungibile su ${apiUrl}: salto i flussi con il tag api.`);
    excludedTags.push('api');
  }
} else {
  excludedTags.push('design', 'dev');
  // Render Free sleeps when idle and takes up to a minute to wake up: wait for it.
  apiUrl = preview.EXPO_PUBLIC_API_URL;
  if (!apiUrl) {
    console.warn('Manca EXPO_PUBLIC_API_URL nel profilo preview di eas.json: salto i flussi con il tag api.');
    excludedTags.push('api');
  } else {
    console.log(`Controllo il backend della build preview su ${apiUrl} (fino a 90 s, Render si sveglia)...`);
    if (!(await apiReachable(apiUrl, 90000))) {
      console.warn(`Backend non raggiungibile su ${apiUrl} dopo 90 s: salto i flussi con il tag api.`);
      excludedTags.push('api');
    }
  }
}
const flowsDir = new URL('../.maestro/', import.meta.url);
const files = readdirSync(flowsDir)
  .filter((file) => file.endsWith('.yaml'))
  .map((file) => ({ file, tags: flowTags(readFileSync(new URL(file, flowsDir), 'utf8')) }));
const { flows, problems } = selectFlows(files, onlyFlows, excludedTags);
if (problems.length > 0) {
  for (const problem of problems) console.error(problem);
  process.exit(1);
}
if (excludedTags.length > 0) console.log(`Salto i flussi con i tag: ${excludedTags.join(', ')}.`);

const supabaseUrl = preview.EXPO_PUBLIC_SUPABASE_URL;
// The value is never printed: only whether it is usable.
const key = checkSecretKey(secretKey());
if (!supabaseUrl || !key) {
  console.error(
    'Per accedere servono EXPO_PUBLIC_SUPABASE_URL nel profilo preview di eas.json e una chiave ' +
      'sb_secret_ valida in TARA_E2E_SUPABASE_SECRET_KEY (docs/processo.md, "Segreti").',
  );
  process.exit(1);
}
let email;
try {
  email = await e2eEmail(supabaseUrl, key);
} catch (error) {
  console.error(error instanceof Error ? error.message : 'Utente e2e non trovato.');
  process.exit(1);
}

// Second code inside a flow: a random path on 127.0.0.1, so no other program guesses it. The
// Maestro scripts run on this PC (not on the emulator), so they reach it.
const otpPath = `/${randomUUID()}`;
const otpServer = createServer((request, response) => {
  void otpResponse(request.url, otpPath, () => freshOtp(supabaseUrl, key, email)).then(
    ({ status, body }) => {
      response.writeHead(status, { 'Content-Type': 'text/plain; charset=utf-8' });
      response.end(body);
    },
  );
});
await new Promise((resolve) => otpServer.listen(0, '127.0.0.1', resolve));
const otpUrl = `http://127.0.0.1:${otpServer.address().port}${otpPath}`;

// Without a backend nothing syncs, and deleting only the auth user would orphan its server
// data: the reset runs only when the api flows run.
const steps = excludedTags.includes('api') ? null : accountSteps(supabaseUrl, key, apiUrl);
if (steps === null) console.log("Backend non raggiungibile: niente azzeramento dell'account e2e.");

// One Maestro run per flow: each flow starts from a clean app and an empty account and signs
// in again, and a code works once, so every flow gets its own.
const failed = [];
try {
  for (const flow of flows) {
    const name = flow.replace(/\.yaml$/, '');
    let otp;
    try {
      if (steps !== null) await resetE2eAccount(email, steps);
      otp = await freshOtp(supabaseUrl, key, email);
    } catch (error) {
      console.error(`${name}: ${error instanceof Error ? error.message : 'account non pronto'}`);
      failed.push(name);
      continue;
    }
    const args = ['--device', device, 'test', join('.maestro', flow), '--test-output-dir', join('e2e-results', name)];
    args.push(...baseArgs, '-e', `EMAIL=${email}`, '-e', `OTP=${otp}`, '-e', `OTP_URL=${otpUrl}`);
    if ((await runAsync('maestro', args, env)) !== 0) failed.push(name);
  }
} finally {
  otpServer.close();
}
const failedList = failed.length > 0 ? ` (${failed.join(', ')})` : '';
console.log(`\nFlussi: ${flows.length}, falliti: ${failed.length}${failedList}.`);
process.exit(failed.length === 0 ? 0 : 1);
