/**
 * Client HTTP della sincronizzazione (RNF-03): `POST /v1/sync/push` e `GET /v1/sync/pull`.
 * Non conosce il database del telefono: trasporta soltanto i JSON del contratto e traduce
 * i codici di risposta in un motivo di fallimento che il giro di sync sa interpretare.
 */

/** Una riga di una tabella sincronizzata, così come viaggia sul filo. */
export type Change = { table: string; row: Record<string, unknown> };

export interface PushBody {
  device_id: string;
  schema_version: number;
  changes: Change[];
}

export interface PushResult {
  table: string;
  /** Chiave primaria della riga: nomi di colonna con valori stringa. */
  key: Record<string, string>;
  status: string;
  reason: string | null;
  row: Record<string, unknown> | null;
}

export interface PullPage {
  epoch: string;
  changes: Change[];
  next: number;
  has_more: boolean;
  reset: boolean;
}

export type SyncFailure =
  | 'offline'
  | 'unauthorized'
  | 'gone'
  | 'consent'
  | 'upgrade'
  | 'server'
  | 'invalid';

export interface SyncApiOptions {
  apiUrl: string;
  fetch?: typeof globalThis.fetch;
  timeoutMs: number;
}

export interface PullQuery {
  since: number;
  limit: number;
  deviceId: string;
  epoch: string;
}

export interface RequestFailure {
  kind: 'failed';
  reason: SyncFailure;
  /** Con `consent`, le righe di consenso che il server manda insieme al 403 del pull. */
  consent?: Change[];
}

type Outcome<T> = { kind: 'ok'; value: T } | RequestFailure;

const STATUS_FAILURES: Record<number, SyncFailure> = {
  401: 'unauthorized',
  403: 'consent',
  410: 'gone',
  426: 'upgrade',
  422: 'invalid',
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isChange(value: unknown): value is Change {
  return isRecord(value) && typeof value.table === 'string' && isRecord(value.row);
}

function isPushResult(value: unknown): value is PushResult {
  if (!isRecord(value)) return false;
  if (typeof value.table !== 'string' || typeof value.status !== 'string') return false;
  if (!isRecord(value.key) || !Object.values(value.key).every((v) => typeof v === 'string')) {
    return false;
  }
  if (value.reason !== null && typeof value.reason !== 'string') return false;
  return value.row === null || isRecord(value.row);
}

function isPushResponse(value: unknown): value is { results: PushResult[] } {
  return isRecord(value) && Array.isArray(value.results) && value.results.every(isPushResult);
}

function isPullPage(value: unknown): value is PullPage {
  return (
    isRecord(value) &&
    typeof value.epoch === 'string' &&
    Array.isArray(value.changes) &&
    value.changes.every(isChange) &&
    typeof value.next === 'number' &&
    typeof value.has_more === 'boolean' &&
    typeof value.reset === 'boolean'
  );
}

/**
 * Le righe `consent_record` nel corpo di un 403 (spec 6.9), e nessun'altra tabella. Undefined se
 * il corpo non le ha (il push, un server più vecchio) o non si legge: resta un 403 senza righe.
 */
async function consentRows(response: Response): Promise<Change[] | undefined> {
  try {
    const body: unknown = await response.json();
    if (!isRecord(body) || !Array.isArray(body.changes) || !body.changes.every(isChange)) {
      return undefined;
    }
    return body.changes.filter((change) => change.table === 'consent_record');
  } catch {
    return undefined;
  }
}

/** Esegue la richiesta con timeout e traduce codice e corpo; il timer copre anche la lettura. */
async function request<T>(
  url: string,
  init: RequestInit,
  { fetch = globalThis.fetch, timeoutMs }: SyncApiOptions,
  accept: (body: unknown) => body is T,
): Promise<Outcome<T>> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    let response: Response;
    try {
      response = await fetch(url, { ...init, signal: controller.signal });
    } catch {
      return { kind: 'failed', reason: 'offline' };
    }
    const mapped = STATUS_FAILURES[response.status];
    if (mapped === 'consent') {
      return { kind: 'failed', reason: mapped, consent: await consentRows(response) };
    }
    if (mapped) return { kind: 'failed', reason: mapped };
    // Anche un 2xx diverso da 200 (es. 204) è `server`: il contratto prevede solo 200.
    if (response.status !== 200) return { kind: 'failed', reason: 'server' };
    let body: unknown;
    try {
      body = await response.json();
    } catch {
      // Un abort a metà lettura è un timeout, non un JSON rotto.
      return { kind: 'failed', reason: controller.signal.aborted ? 'offline' : 'invalid' };
    }
    return accept(body) ? { kind: 'ok', value: body } : { kind: 'failed', reason: 'invalid' };
  } finally {
    clearTimeout(timer);
  }
}

const base = (apiUrl: string) => apiUrl.replace(/\/+$/, '');

export async function pushChanges(
  token: string,
  body: PushBody,
  opts: SyncApiOptions,
): Promise<{ kind: 'ok'; results: PushResult[] } | RequestFailure> {
  const outcome = await request(
    `${base(opts.apiUrl)}/v1/sync/push`,
    {
      method: 'POST',
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify(body),
    },
    opts,
    isPushResponse,
  );
  return outcome.kind === 'ok' ? { kind: 'ok', results: outcome.value.results } : outcome;
}

export async function pullChanges(
  token: string,
  query: PullQuery,
  opts: SyncApiOptions,
): Promise<{ kind: 'ok'; page: PullPage } | RequestFailure> {
  const qs =
    `since=${encodeURIComponent(String(query.since))}` +
    `&device_id=${encodeURIComponent(query.deviceId)}` +
    `&limit=${encodeURIComponent(String(query.limit))}` +
    `&epoch=${encodeURIComponent(query.epoch)}`;
  const outcome = await request(
    `${base(opts.apiUrl)}/v1/sync/pull?${qs}`,
    {
      method: 'GET',
      headers: { Accept: 'application/json', Authorization: `Bearer ${token}` },
    },
    opts,
    isPullPage,
  );
  return outcome.kind === 'ok' ? { kind: 'ok', page: outcome.value } : outcome;
}
