// Same-origin HTTPS handler. Only the function ever receives DATABASE_URL.
import { timingSafeEqual } from 'node:crypto';
import pg from 'pg';
import { accountFor, handleAuth, type OtpProvider } from './auth.ts';
import { execute } from './cloud.ts';
import {
  type Connections,
  type DB,
  type Operation,
  operations,
  digest,
  fail,
  invalid,
  unauthorized,
  storageError,
  payload,
} from './protocol.ts';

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

export function createApi(pool: Connections, admin: string, provider?: OtpProvider) {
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
        if (url.pathname.startsWith('/v1/auth/')) return await handleAuth(pool, req, provider);
        if (op !== 'GET /v1/trip' && url.search) invalid();
        if (!Object.hasOwn(operations, op)) fail(404, 'not_found');
        if ((op === 'POST /v1/create' || op === 'POST /v1/join') && !register()) fail(429, 'rate_limited');
        const auth = /^Bearer ([\w-]{1,256})$/.exec(req.headers.get('authorization') || '');
        const token = digest(auth?.[1] ?? '');
        if (!auth && op !== 'GET /v1/health' && op !== 'POST /v1/join') unauthorized();
        if (op === 'POST /v1/create' && !timingSafeEqual(token, secret)) unauthorized();
        // Reject untrusted multi-megabyte uploads before reading them. The
        // transaction authorizes them again after the body has arrived.
        if (op === 'POST /v1/cloud/create' || op === 'POST /v1/cloud/backup') {
          if (!(await run(pool, false, (db) => accountFor(db, token)))) unauthorized();
        }
        if (op === 'PUT /v1/trip') {
          const valid = await run(pool, false, (db) =>
            db.query('SELECT 1 FROM tripbook.devices WHERE token=$1', [token]),
          );
          if (!valid.rows.length) unauthorized();
        }
        let since = 0;
        let role: string | null = null;
        if (op === 'GET /v1/trip' && url.search) {
          const value = url.searchParams.get('since') ?? '0';
          role = url.searchParams.get('role');
          if (
            url.searchParams.size !== Number(url.searchParams.has('since')) + Number(role !== null) ||
            (role !== null && role !== 'viewer' && role !== 'editor' && role !== 'owner') ||
            !value ||
            !/^\d+$/.test(value) ||
            !Number.isSafeInteger(+value)
          )
            invalid();
          since = Number(value);
        }
        const body = req.method === 'GET' ? {} : await payload(req, op);
        return await run(pool, op !== 'GET /v1/trip' && op !== 'GET /v1/health', (db) =>
          execute(db, op, token, body, since, role),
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
