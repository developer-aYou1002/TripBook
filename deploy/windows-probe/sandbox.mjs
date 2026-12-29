// The named factory dispatches Request objects in process. Never use the
// default Neon handler here: it would open an external PostgreSQL connection.
import { createApi } from '../../neon/index.ts';
import { createTestPool } from '../../neon/test-pool.ts';

const failure = () => new Error('本地旅行服务自检失败');
const room = 'tripbook-local-probe';
const payload = JSON.stringify({ title: '旅行自检', plans: [{ entries: [{ amount: 29.36 }] }] });

async function roundtrip(pool) {
  // Retain the sole PGlite connection until the post-rollback check finishes.
  // A fixed ID also makes any leftover row fail the next insert.
  const db = await pool.connect();
  try {
    await db.query('BEGIN');
    try {
      await db.query('INSERT INTO tripbook.rooms(id,revision,trip) VALUES($1,1,$2)', [room, payload]);
      const { rows } = await db.query('SELECT trip FROM tripbook.rooms WHERE id=$1', [room]);
      if (rows.length !== 1 || rows[0].trip !== payload) throw failure();
    } finally {
      await db.query('ROLLBACK');
    }
    const after = await db.query('SELECT 1 FROM tripbook.rooms WHERE id=$1', [room]);
    if (after.rows.length !== 0) throw failure();
    return { ok: true };
  } finally {
    db.release();
  }
}

export async function createSandbox() {
  const pool = await createTestPool().catch(() => { throw failure(); });
  const api = createApi(pool);

  // Serialize the fixed probes, including reading the registration body, so
  // that close() cannot tear down a request still waiting to acquire a lease.
  let tail = Promise.resolve();
  let closing;
  function probe(operation) {
    if (closing) return Promise.reject(failure());
    const result = tail.then(operation).catch(() => { throw failure(); });
    tail = result.catch(() => {});
    return result;
  }

  return Object.freeze({
    health: () => probe(async () => {
      const response = await api.fetch(new Request('https://tripbook.invalid/v1/health'));
      const body = await response.json();
      if (response.status !== 200 || body.service !== 'tripbook' || body.protocol !== 1) throw failure();
      return { service: 'tripbook', protocol: 1 };
    }),
    registration: () => probe(async () => {
      const response = await api.fetch(new Request('https://tripbook.invalid/v1/auth/register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: '{"probe":"connection"}',
      }));
      const body = await response.json();
      if (response.status !== 200 || body.service !== 'tripbook' || body.registration !== 'invite') throw failure();
      return { service: 'tripbook', registration: 'invite' };
    }),
    roundtrip: () => probe(() => roundtrip(pool)),
    close() {
      closing ??= tail.then(() => pool.end()).catch(() => { throw failure(); });
      return closing;
    },
  });
}
