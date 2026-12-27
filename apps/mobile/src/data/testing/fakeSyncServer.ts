import type { PushBody, PushResult } from '../sync/syncApi';

/** Il dispositivo delle righe messe sul server finto dai test: un altro telefono. */
export const OTHER_PHONE = '0195f1a2-0000-7000-8000-0000000000ff';
export const EPOCH = '0195f1a2-0000-7000-8000-00000000e001';

interface Stored {
  seq: number;
  table: string;
  row: Record<string, unknown>;
  origin: string;
}

export interface FakeRequest {
  path: string;
  query: URLSearchParams;
  token: string | null;
  body: PushBody | null;
}

type Intercept = (request: FakeRequest) => Response | undefined;

const keyColumn = (table: string) =>
  table === 'recipe' ? 'food_id' : table === 'user_setting' ? 'key' : 'id';

export const json = (value: unknown, status = 200) =>
  new Response(JSON.stringify(value), { status });

const liveSlotName = (row: Record<string, unknown>) =>
  (row.deleted_at ?? null) === null && (row.archived_at ?? null) === null
    ? `${String(row.user_id)}|${String(row.name).trim().toLowerCase()}`
    : null;

/**
 * Il server finto, in memoria: il push salva ogni riga con un `server_seq` nuovo, il pull le
 * restituisce in ordine di `server_seq` e toglie l'eco dopo il taglio della pagina, come il
 * backend. Come il backend rifiuta un pasto attivo con il nome di un altro pasto attivo
 * (`unique:meal_slot_name_once`), e di un consenso già registrato accetta solo la revoca, o una
 * revoca più recente (`consent_append_only`). Con `consent`, sempre come il backend, senza un
 * consenso attivo risponde 403 ai dati, e quello del pull porta le sole righe di consenso.
 * `intercept` può rispondere al posto suo a una richiesta.
 */
export function fakeServer(
  options: { pageSize?: number; reject?: Set<string>; consent?: boolean } = {},
) {
  const state = {
    epoch: EPOCH,
    purgedSeq: 0,
    seq: 0,
    rows: new Map<string, Stored>(),
    requests: [] as FakeRequest[],
    intercept: undefined as Intercept | undefined,
  };

  const put = (table: string, row: Record<string, unknown>, origin = OTHER_PHONE) => {
    state.seq += 1;
    state.rows.set(`${table}|${String(row[keyColumn(table)])}`, {
      seq: state.seq,
      table,
      row,
      origin,
    });
  };

  const nameTaken = (row: Record<string, unknown>) => {
    const name = liveSlotName(row);
    return (
      name !== null &&
      [...state.rows.values()].some(
        (stored) =>
          stored.table === 'meal_slot' &&
          stored.row.id !== row.id &&
          liveSlotName(stored.row) === name,
      )
    );
  };

  const consents = () =>
    [...state.rows.values()]
      .filter((stored) => stored.table === 'consent_record')
      .sort((a, b) => a.seq - b.seq);
  const refusesData = () =>
    options.consent === true &&
    !consents().some(({ row }) => (row.revoked_at ?? null) === null && row.deleted_at === null);

  /** L'esito di una riga di consenso che il server ha già; null se la revoca si accetta. */
  const knownConsent = (row: Record<string, unknown>) => {
    const known = state.rows.get(`consent_record|${String(row.id)}`)?.row;
    if (!known) return null;
    const changed = Object.keys(row).filter(
      (column) => column !== 'updated_at' && row[column] !== known[column],
    );
    if (changed.length === 0) return { status: 'stale', reason: null, row: known };
    const later =
      row.revoked_at !== null &&
      (known.revoked_at === null || String(row.revoked_at) > String(known.revoked_at));
    return changed.join() === 'revoked_at' && later
      ? null
      : { status: 'rejected', reason: 'consent_append_only', row: null };
  };

  const push = (body: PushBody) => {
    if (body.changes.some(({ table }) => table !== 'consent_record') && refusesData()) {
      return json({ detail: 'Consenso mancante' }, 403);
    }
    const results: PushResult[] = body.changes.map((change) => {
      const column = keyColumn(change.table);
      const key = String(change.row[column]);
      const known = change.table === 'consent_record' ? knownConsent(change.row) : null;
      if (known) return { table: change.table, key: { [column]: key }, ...known };
      const reason =
        (options.reject?.has(key) ?? false)
          ? 'check:test'
          : change.table === 'meal_slot' && nameTaken(change.row)
            ? 'unique:meal_slot_name_once'
            : null;
      if (reason === null) put(change.table, change.row, body.device_id);
      return {
        table: change.table,
        key: { [column]: key },
        status: reason === null ? 'applied' : 'rejected',
        reason,
        row: null,
      };
    });
    return json({ results });
  };

  const pull = (query: URLSearchParams) => {
    if (refusesData()) {
      const changes = consents().map(({ table, row }) => ({ table, row }));
      return json({ detail: 'Consenso mancante', changes }, 403);
    }
    const since = Number(query.get('since'));
    const limit = Math.min(Number(query.get('limit')), options.pageSize ?? 500);
    const epoch = query.get('epoch') ?? '';
    if ((since > 0 && since < state.purgedSeq) || (epoch !== '' && epoch !== state.epoch)) {
      return json({ epoch: state.epoch, changes: [], next: 0, has_more: false, reset: true });
    }
    const after = [...state.rows.values()]
      .filter((stored) => stored.seq > since)
      .sort((a, b) => a.seq - b.seq);
    const page = after.slice(0, limit);
    return json({
      epoch: state.epoch,
      changes: page
        .filter((stored) => stored.origin !== query.get('device_id'))
        .map((stored) => ({ table: stored.table, row: stored.row })),
      next: page.length > 0 ? page[page.length - 1]!.seq : since,
      has_more: after.length > limit,
      reset: false,
    });
  };

  const fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input));
    const authorization = new Headers(init?.headers).get('Authorization');
    const request: FakeRequest = {
      path: url.pathname,
      query: url.searchParams,
      token: authorization?.replace('Bearer ', '') ?? null,
      body: init?.body ? (JSON.parse(String(init.body)) as PushBody) : null,
    };
    state.requests.push(request);
    const replaced = state.intercept?.(request);
    if (replaced) return replaced;
    return request.path === '/v1/sync/push' ? push(request.body!) : pull(request.query);
  }) as typeof globalThis.fetch;

  const pulls = () => state.requests.filter((request) => request.path === '/v1/sync/pull');
  const pushes = () => state.requests.filter((request) => request.path === '/v1/sync/push');
  /** Le righe vive di una tabella sul server. */
  const live = (table: string) =>
    [...state.rows.values()]
      .filter((stored) => stored.table === table && (stored.row.deleted_at ?? null) === null)
      .map((stored) => stored.row);
  return { state, put, fetch, pulls, pushes, live };
}

export type FakeServer = ReturnType<typeof fakeServer>;
