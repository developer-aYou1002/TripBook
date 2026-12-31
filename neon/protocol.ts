import { createHash, randomBytes } from 'node:crypto';

export type Row = Record<string, unknown>;
export interface DB {
  query(sql: string, args?: unknown[]): Promise<{ rows: Row[] }>;
  release(destroy?: boolean): void;
}
export interface Connections {
  connect(): Promise<DB>;
}
export const operations = {
  'GET /v1/health': [],
  'POST /v1/create': ['device', 'trip'],
  'POST /v1/join': ['device', 'invite'],
  'POST /v1/invite': ['role'],
  'GET /v1/trip': [],
  'PUT /v1/trip': ['revision', 'trip'],
  'GET /v1/devices': [],
  'POST /v1/revoke': ['id'],
  'POST /v1/role': ['id', 'role'],
  'POST /v1/leave': [],
  'GET /v1/cloud/list': [],
  'POST /v1/cloud/create': ['device', 'trip'],
  'POST /v1/cloud/bind': ['token'],
  'POST /v1/cloud/restore': ['room', 'device'],
  'POST /v1/cloud/detach': ['token'],
  'POST /v1/cloud/backup': ['trip'],
  'POST /v1/cloud/read': ['id'],
  'POST /v1/cloud/delete': ['id'],
} satisfies Record<string, string[]>;
export type Operation = keyof typeof operations;
export const digest = (s: string) => createHash('sha256').update(s).digest();
export const random = (bytes = 16) => randomBytes(bytes).toString('base64url');
const isObject = (value: unknown): value is Row =>
  value !== null && typeof value === 'object' && !Array.isArray(value);

export function reply(status: number, body?: Row): Response {
  const headers = new Headers({ 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
  if (status === 429) headers.set('Retry-After', '2');
  return body === undefined
    ? new Response(null, { status, headers })
    : Response.json(body, { status, headers });
}

export function fail(status: number, error: string): never {
  throw reply(status, { error });
}
export function invalid(): never {
  fail(400, 'invalid_request');
}
export function unauthorized(): never {
  fail(401, 'unauthorized');
}
function large(): never {
  fail(413, 'too_large');
}
export function storageError() {
  return reply(500, { error: 'storage_error' });
}

// The shared JavaScript engine validates each bill against its trip type.
// The API enforces the common envelope on all writes, including manual backups.
// A journal records device-supplied activity, never the caller's authority.
const kinds = new Set(['add', 'edit', 'delete', 'restore', 'change', 'resolve']);
const label = (v: unknown, length: number) =>
  typeof v === 'string' && v.length <= length && v.trim().length > 0 && !/\p{Cs}/u.test(v);
function journal(value: unknown, island: boolean) {
  if (!isObject(value) || value.version !== 1 || !Array.isArray(value.events) || value.events.length > 120)
    invalid();
  const seen = new Set<string>();
  for (const event of value.events) {
    if (!isObject(event)) invalid();
    const { id, at, who, text, plan, type, bill, slot, ref } = event;
    if (
      typeof id !== 'string' || !/^[a-f0-9]{20}$/.test(id) || seen.has(id) ||
      typeof at !== 'number' || !Number.isSafeInteger(at) || at <= 0 ||
      !label(who, 48) || !label(text, 240) ||
      typeof plan !== 'number' || !Number.isInteger(plan) || plan < 0 || plan > (island ? 1 : 7) ||
      typeof type !== 'string' || !kinds.has(type) ||
      (ref !== undefined && (typeof ref !== 'string' || ref.length > 80)) ||
      (type === 'delete' ? !isObject(bill) || !label(slot, 60) : bill !== undefined || slot !== undefined)
    ) invalid();
    seen.add(id);
  }
}

// The lock is shared trip content, separate from the local active tab. An
// explicit unlock survives later edits, even if only one custom plan remains.
function planLock(trip: Row) {
  const { planLock: key, plans, kind } = trip;
  if (kind === 'nanao') {
    if (key !== 'none' && key !== 'A' && key !== 'B') invalid();
    return;
  }
  if (kind !== 'custom' || !Array.isArray(plans) || plans.length < 1 || plans.length > 8) invalid();
  if (key === 'none') return;
  if (typeof key !== 'string' || !/^[0-7]$/.test(key) || plans.length < 2 || !isObject(plans[Number(key)]))
    invalid();
}

// Check bytes while reading as Content-Length may be missing.
export async function payload(req: Request, op: Operation) {
  const type = req.headers.get('content-type');
  if (type && type.split(';')[0].trim().toLowerCase() !== 'application/json') invalid();
  const fields: string[] = operations[op];
  const limit = fields.includes('trip') ? 6 << 20 : 4096;
  if (Number(req.headers.get('content-length')) > limit) large();
  const chunks: Uint8Array[] = [];
  let n = 0;
  const reader = req.body?.getReader();
  if (reader) {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      n += value.byteLength;
      if (n > limit) {
        void reader.cancel().catch(() => {});
        large();
      }
      chunks.push(value);
    }
  }
  let body: unknown;
  try {
    const raw = new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks, n)).trim();
    body = !fields.length && !raw ? {} : JSON.parse(raw);
  } catch {
    invalid();
  }
  if (!isObject(body) || Object.keys(body).some((key) => !fields.includes(key))) invalid();
  if (fields.includes('device')) {
    if (typeof body.device !== 'string') invalid();
    const name = body.device.trim();
    if (!name || name.length > 128 || [...name].length > 64 || /[\p{Cc}\p{Cs}]/u.test(name)) invalid();
    body.device = name;
  }
  if (fields.includes('trip')) {
    if (!isObject(body.trip)) invalid();
    // Only set these internal flags after checking the request field allowlist.
    body.hasJournal = Object.hasOwn(body.trip, 'journal');
    if (body.hasJournal) journal(body.trip.journal, body.trip.kind === 'nanao');
    body.hasPlanLock = Object.hasOwn(body.trip, 'planLock');
    if (body.hasPlanLock) planLock(body.trip);
    let trip: string;
    try {
      trip = JSON.stringify(body.trip);
    } catch {
      invalid();
    }
    if (Buffer.byteLength(trip) > 5 << 20) large();
    body.trip = trip;
  }
  if (op === 'PUT /v1/trip' && (!Number.isSafeInteger(body.revision) || Number(body.revision) < 1))
    invalid();
  for (const field of ['id', 'room', 'token']) {
    const value = body[field];
    if (fields.includes(field) && (typeof value !== 'string' || !/^[a-zA-Z0-9_-]{1,128}$/.test(value)))
      invalid();
  }
  if ((op === 'POST /v1/role' || 'role' in body) && body.role !== 'viewer' && body.role !== 'editor')
    invalid();
  return body;
}
