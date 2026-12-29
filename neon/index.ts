// Same-origin HTTPS handler. Only the function ever receives DATABASE_URL.
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import pg from 'pg';

type Row = Record<string, unknown>;
interface DB {
  query(sql: string, args?: unknown[]): Promise<{ rows: Row[] }>;
  release(destroy?: boolean): void;
}
interface Connections {
  connect(): Promise<DB>;
}
const operations = {
  'GET /v1/health': [],
  'POST /v1/create': ['device', 'trip'],
  'POST /v1/join': ['device', 'invite'],
  'POST /v1/invite': [],
  'GET /v1/trip': [],
  'PUT /v1/trip': ['revision', 'trip'],
  'GET /v1/devices': [],
  'POST /v1/revoke': ['id'],
  'POST /v1/leave': [],
} satisfies Record<string, string[]>;
type Operation = keyof typeof operations;
const digest = (s: string) => createHash('sha256').update(s).digest();
const random = (bytes = 16) => randomBytes(bytes).toString('base64url');
const isObject = (value: unknown): value is Row =>
  value !== null && typeof value === 'object' && !Array.isArray(value);

function reply(status: number, body?: Row): Response {
  const headers = new Headers({ 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
  if (status === 429) headers.set('Retry-After', '2');
  return body === undefined
    ? new Response(null, { status, headers })
    : Response.json(body, { status, headers });
}

function fail(status: number, error: string): never {
  throw reply(status, { error });
}
function invalid(): never {
  fail(400, 'invalid_request');
}
function unauthorized(): never {
  fail(401, 'unauthorized');
}
function large(): never {
  fail(413, 'too_large');
}
function storageError() {
  return reply(500, { error: 'storage_error' });
}

// Check bytes while reading as Content-Length may be missing.
async function payload(req: Request, op: Operation) {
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
  if (op === 'POST /v1/revoke' && (typeof body.id !== 'string' || !body.id || body.id.includes('\0')))
    invalid();
  return body;
}

async function run<T>(pool: Connections, transaction: boolean, work: (db: DB) => Promise<T>) {
  const db = await pool.connect();
  let destroy = false;
  try {
    if (transaction) await db.query('BEGIN ISOLATION LEVEL READ COMMITTED');
    const value = await work(db);
    if (transaction) await db.query('COMMIT');
    return value;
  } catch (err) {
    if (transaction) {
      try {
        await db.query('ROLLBACK');
      } catch {
        destroy = true;
      }
    }
    throw err;
  } finally {
    db.release(destroy);
  }
}

async function issue(db: DB, room: unknown, device: unknown, owner: boolean, revision: number) {
  const token = random(32);
  await db.query('INSERT INTO tripbook.devices(id,room,device,owner,token) VALUES($1,$2,$3,$4,$5)', [
    random(),
    room,
    device,
    owner,
    digest(token),
  ]);
  return { room, token, owner, revision };
}

async function execute(db: DB, op: Operation, token: Buffer, body: Row, since: number) {
  if (op === 'GET /v1/health') {
    await db.query('SELECT 1 FROM tripbook.rooms, tripbook.devices, tripbook.invites LIMIT 0');
    return reply(200, { service: 'tripbook', protocol: 1 });
  }
  if (op === 'POST /v1/create') {
    const room = random();
    await db.query('INSERT INTO tripbook.rooms(id,revision,trip) VALUES($1,1,$2)', [room, body.trip]);
    return reply(200, await issue(db, room, body.device, true, 1));
  }
  if (op === 'GET /v1/trip') {
    // Most polls are unchanged. Do not return the snapshot to the function in that case.
    const [row] = (
      await db.query(
        `SELECT r.revision, CASE WHEN r.revision <> $2 THEN r.trip END AS trip
       FROM tripbook.rooms r JOIN tripbook.devices d ON d.room=r.id WHERE d.token=$1`,
        [token, since],
      )
    ).rows;
    if (!row) unauthorized();
    return row.trip === null
      ? reply(204)
      : reply(200, { revision: Number(row.revision), trip: JSON.parse(String(row.trip)) });
  }
  // Lock the room before changing an invitation or device. Never take these
  // locks in reverse order. Recheck authorization AFTER waiting for the room.
  if (op === 'POST /v1/join') {
    if (typeof body.invite !== 'string') fail(401, 'invalid_invite');
    const code = digest(body.invite);
    const [row] = (
      await db.query(
        `SELECT id,revision,trip FROM tripbook.rooms WHERE id=(
        SELECT room FROM tripbook.invites WHERE digest=$1) FOR UPDATE`,
        [code],
      )
    ).rows;
    if (
      !row ||
      !(
        await db.query(
          'DELETE FROM tripbook.invites WHERE room=$1 AND digest=$2 AND expires>clock_timestamp() RETURNING room',
          [row.id, code],
        )
      ).rows.length
    )
      fail(401, 'invalid_invite');
    const guest = await issue(db, row.id, body.device, false, Number(row.revision));
    return reply(200, { ...guest, trip: JSON.parse(String(row.trip)) });
  }
  const [lock] = (
    await db.query(
      'SELECT id FROM tripbook.rooms WHERE id=(SELECT room FROM tripbook.devices WHERE token=$1) FOR UPDATE',
      [token],
    )
  ).rows;
  if (!lock) unauthorized();
  const room = lock.id;
  const [member] = (
    await db.query('SELECT owner FROM tripbook.devices WHERE room=$1 AND token=$2', [room, token])
  ).rows;
  if (!member) unauthorized();
  if (op === 'PUT /v1/trip') {
    const [row] = (
      await db.query(
        'UPDATE tripbook.rooms SET revision=revision+1, trip=$1 WHERE id=$2 AND revision=$3 RETURNING revision',
        [body.trip, room, body.revision],
      )
    ).rows;
    if (!row) fail(409, 'conflict');
    return reply(200, { revision: Number(row.revision) });
  }
  if (op === 'POST /v1/leave') {
    if (member.owner) await db.query('DELETE FROM tripbook.rooms WHERE id=$1', [room]);
    else await db.query('DELETE FROM tripbook.devices WHERE token=$1', [token]);
    return reply(200, { ok: true });
  }
  if (!member.owner) fail(403, 'forbidden');
  switch (op) {
    case 'POST /v1/invite': {
      const invite = random();
      await db.query(
        `INSERT INTO tripbook.invites(room,digest,expires) VALUES($1,$2,clock_timestamp()+interval '900 seconds')
         ON CONFLICT(room) DO UPDATE SET digest=excluded.digest,expires=excluded.expires`,
        [room, digest(invite)],
      );
      return reply(200, { invite, expiresIn: 900 });
    }
    case 'GET /v1/devices': {
      const { rows } = await db.query(
        'SELECT id,device,owner FROM tripbook.devices WHERE room=$1 ORDER BY owner DESC,added,id',
        [room],
      );
      return reply(200, { devices: rows });
    }
    case 'POST /v1/revoke':
      if (
        !(
          await db.query(
            'DELETE FROM tripbook.devices WHERE room=$1 AND id=$2 AND NOT owner RETURNING id',
            [room, body.id],
          )
        ).rows.length
      )
        fail(404, 'no_guest');
      await db.query('DELETE FROM tripbook.invites WHERE room=$1', [room]);
      return reply(200, { ok: true });
  }
}

function bucket(rate: number, burst: number) {
  let last = performance.now(),
    balance = burst;
  return () => {
    const time = performance.now();
    balance = Math.min(burst, balance + ((time - last) * rate) / 1000);
    last = time;
    if (balance < 1) return false;
    balance--;
    return true;
  };
}

export function createApi(pool: Connections, admin: string) {
  if (!/^[a-zA-Z0-9_-]{32,256}$/.test(admin)) throw new Error('TRIPBOOK_ADMIN 未正确设置');
  const secret = digest(admin),
    all = bucket(60, 120),
    register = bucket(1, 30);
  let pending = 0;
  return {
    async fetch(req: Request): Promise<Response> {
      pending++;
      try {
        const url = new URL(req.url);
        const op = (req.method + ' ' + url.pathname) as Operation;
        if (pending > 12 || !all()) fail(429, 'rate_limited');
        if (op !== 'GET /v1/trip' && url.search) invalid();
        if (!Object.hasOwn(operations, op)) fail(404, 'not_found');
        if ((op === 'POST /v1/create' || op === 'POST /v1/join') && !register()) fail(429, 'rate_limited');
        const auth = /^Bearer ([\w-]{1,256})$/.exec(req.headers.get('authorization') || '');
        const token = digest(auth?.[1] ?? '');
        if (!auth && op !== 'GET /v1/health' && op !== 'POST /v1/join') unauthorized();
        if (op === 'POST /v1/create' && !timingSafeEqual(token, secret)) unauthorized();
        if (op === 'PUT /v1/trip') {
          const valid = await run(pool, false, (db) =>
            db.query('SELECT 1 FROM tripbook.devices WHERE token=$1', [token]),
          );
          if (!valid.rows.length) unauthorized();
        }
        let since = 0;
        if (op === 'GET /v1/trip' && url.search) {
          const value = url.searchParams.get('since');
          if (
            url.searchParams.size !== 1 ||
            !value ||
            !/^\d+$/.test(value) ||
            !Number.isSafeInteger(+value)
          )
            invalid();
          since = Number(value);
        }
        const body = req.method === 'GET' ? {} : await payload(req, op);
        return await run(pool, op !== 'GET /v1/trip' && op !== 'GET /v1/health', (db) =>
          execute(db, op, token, body, since),
        );
      } catch (err) {
        return err instanceof Response ? err : storageError();
      } finally {
        pending--;
      }
    },
  };
}

let api: ReturnType<typeof createApi> | undefined;
export default {
  async fetch(req: Request): Promise<Response> {
    try {
      if (!api) {
        const connectionString = process.env.DATABASE_URL;
        if (!connectionString) return storageError();
        const pool = new pg.Pool({
          connectionString,
          max: 5,
          connectionTimeoutMillis: 5000,
          idleTimeoutMillis: 15000,
          query_timeout: 8000,
        });
        // The pool retires idle clients on disconnect. Never log connection details.
        pool.on('error', () => {});
        api = createApi(pool, process.env.TRIPBOOK_ADMIN || '');
      }
      return await api.fetch(req);
    } catch {
      return storageError();
    }
  },
};
