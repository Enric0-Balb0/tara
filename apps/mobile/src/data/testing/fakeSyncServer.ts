import type { PushBody, PushResult } from '../syncApi';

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
 * (`unique:meal_slot_name_once`). `intercept` può rispondere al posto suo a una richiesta.
 */
export function fakeServer(options: { pageSize?: number; reject?: Set<string> } = {}) {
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

  const push = (body: PushBody) => {
    const results: PushResult[] = body.changes.map((change) => {
      const column = keyColumn(change.table);
      const key = String(change.row[column]);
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
