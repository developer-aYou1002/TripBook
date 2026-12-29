// Authentication grants access to an account. Travel devices remain scoped
// to one room and are revoked by the session foreign key on password reset.
import {
  type DB,
  type Connections,
  type Row,
  digest,
  random,
  fail,
  invalid,
  unauthorized,
  reply,
} from './protocol.ts';
import {
  checkPassword,
  passwordHash,
  matchesPassword,
  matchesRecovery,
  nextRecovery,
} from './credentials.ts';

import { accountSettings, profile, registrationDigest } from './registration.ts';

type Identity = { account: string; session: string };
export async function accountFor(db: DB, token: Buffer): Promise<Identity | null> {
  const [row] = (
    await db.query('SELECT id,account FROM tripbook.sessions WHERE token=$1 AND expires>clock_timestamp()', [
      token,
    ])
  ).rows;
  return row ? { account: String(row.account), session: String(row.id) } : null;
}
const paths: Record<string, string[]> = {
  'POST register': ['username', 'password', 'device', 'inviteCode'],
  'POST profile': ['nickname', 'avatar'],
  'GET invites': [],
  'POST invite': ['days', 'uses'],
  'POST cancel': ['id'],
  'POST login': ['username', 'password', 'device'],
  'POST reset': ['username', 'recoveryCode', 'newPassword'],
  'POST setup': ['username', 'password'],
  'POST change': ['currentPassword', 'newPassword'],
  'POST recovery': ['currentPassword'],
  'GET me': [],
  'POST revoke': ['id'],
  'POST logout': [],
};
type Fields = Record<string, string>;
async function read(req: Request, keys: string[], allowCheck: boolean): Promise<Fields> {
  if (req.method === 'GET') return {};
  if (!/^application\/json(?:\s*;|$)/i.test(req.headers.get('content-type') || '')) invalid();
  const reader = req.body?.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  if (reader)
    for (;;) {
      const data = await reader.read();
      if (data.done) break;
      if ((size += data.value.byteLength) > 4096) {
        void reader.cancel().catch(() => {});
        fail(413, 'too_large');
      }
      chunks.push(data.value);
    }
  let body: unknown;
  try {
    body = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks)) || '{}');
  } catch {
    invalid();
  }
  // A connectivity check exercises exactly the registration POST path.
  // Only the single literal field is accepted. It never reaches credentials().
  if (
    allowCheck &&
    body &&
    typeof body === 'object' &&
    !Array.isArray(body) &&
    Object.keys(body).length === 1 &&
    (body as Row).probe === 'connection'
  )
    return { probe: 'connection' };
  if (
    !body ||
    typeof body !== 'object' ||
    Array.isArray(body) ||
    Object.keys(body).length !== keys.length ||
    !keys.every((k) => Object.hasOwn(body, k) && typeof (body as Row)[k] === 'string')
  )
    invalid();
  const data = body as Fields;
  if ('username' in data) {
    const name = data.username.trim();
    if (!/^[a-zA-Z0-9_\u4e00-\u9fff-]{3,24}$/.test(name) || /^[-_]+$/.test(name))
      fail(400, 'invalid_username');
    data.username = name;
  }
  if ('device' in data) {
    const name = data.device.trim();
    if (!name || [...name].length > 64 || /[\p{Cc}\p{Cs}]/u.test(name)) invalid();
    data.device = name;
  }
  if ('password' in data) checkPassword(data.password);
  if ('newPassword' in data) checkPassword(data.newPassword);
  if ('currentPassword' in data) checkPassword(data.currentPassword);
  return data;
}

async function connection<T>(pool: Connections, work: (db: DB) => Promise<T>, transaction = false) {
  const db = await pool.connect();
  let broken = false;
  try {
    if (transaction) await db.query('BEGIN');
    const result = await work(db);
    if (transaction) await db.query('COMMIT');
    return result;
  } catch (e) {
    if (transaction)
      try {
        await db.query('ROLLBACK');
      } catch {
        broken = true;
      }
    throw e;
  } finally {
    db.release(broken);
  }
}

// These short-lived counters survive cold starts. Count attempts outside
// the account transaction so a failed sign-in cannot roll the counter back.
async function limit(db: DB, key: string, max: number, seconds: number) {
  const [row] = (
    await db.query(
      `INSERT INTO tripbook.auth_limits(bucket,count,expires)
    VALUES($1,1,clock_timestamp()+$2::integer*interval '1 second')
    ON CONFLICT(bucket) DO UPDATE SET
      count=CASE WHEN auth_limits.expires<=clock_timestamp() THEN 1 ELSE auth_limits.count+1 END,
      expires=CASE WHEN auth_limits.expires<=clock_timestamp() THEN excluded.expires ELSE auth_limits.expires END
    RETURNING count`,
      [digest(key), seconds],
    )
  ).rows;
  if (!row || Number(row.count) > max) fail(429, 'rate_limited');
}
async function lookup(pool: Connections, op: string, body: Fields, token?: Buffer) {
  return connection(pool, async (db) => {
    const user = token ? await accountFor(db, token) : null;
    if (token && !user) unauthorized();
    await limit(db, 'password:all', 120, 60);
    if (op === 'register') await limit(db, 'password:register', 30, 60);
    else await limit(db, op + ':' + (user ? user.account : body.username.toLowerCase()), 10, 300);
    await db.query('DELETE FROM tripbook.auth_limits WHERE expires<=clock_timestamp()');
    if (op === 'register') {
      const valid = await db.query(
        'SELECT 1 FROM tripbook.registration_codes WHERE digest=$1 AND remaining>0 AND expires>clock_timestamp()',
        [registrationDigest(body.inviteCode)],
      );
      if (!valid.rows.length) fail(403, 'invalid_invite_code');
      return {};
    }
    const query = user ? 'id=$1' : 'lower(username COLLATE "C")=$1';
    const [account] = (
      await db.query('SELECT id,username,password_hash,recovery_hash FROM tripbook.accounts WHERE ' + query, [
        user ? user.account : body.username.toLowerCase(),
      ])
    ).rows;
    return { account, user };
  });
}
function millis(t: unknown) {
  return t instanceof Date ? t.getTime() : new Date(String(t)).getTime();
}
async function issue(db: DB, account: string, username: string, device: string) {
  const token = random(32);
  await db.query('DELETE FROM tripbook.sessions WHERE expires<=clock_timestamp()');
  const [result] = (
    await db.query(
      `INSERT INTO tripbook.sessions(id,account,token,device,expires)
    VALUES($1,$2,$3,$4,clock_timestamp()+interval '90 days') RETURNING expires`,
      [random(), account, digest(token), device],
    )
  ).rows;
  return { account, username, token, expires: millis(result.expires) };
}
function invalidCode(): never {
  fail(401, 'invalid_recovery');
}
function invalidLogin(): never {
  fail(401, 'invalid_credentials');
}
async function credentials(pool: Connections, op: string, body: Fields, token?: Buffer) {
  // Keep expensive password work outside the database transaction.
  const { account, user } = await lookup(pool, op, body, token);
  if (user && !account) unauthorized();
  const { username, password, newPassword, currentPassword, device } = body;
  if (op === 'register') {
    const next = nextRecovery(),
      hash = await passwordHash(password);
    return connection(
      pool,
      async (db) => {
        // Tentatively consume a use. Username collisions and failed session
        // creation roll it back. Concurrent registrations cannot double-spend.
        const [ticket] = (
          await db.query(
            `UPDATE tripbook.registration_codes SET remaining=remaining-1 WHERE digest=$1 AND remaining>0
            AND expires>clock_timestamp() RETURNING grants_admin`,
            [registrationDigest(body.inviteCode)],
          )
        ).rows;
        if (!ticket) fail(403, 'invalid_invite_code');
        const id = random(32);
        const result = await db.query(
          `INSERT INTO tripbook.accounts(id,username,password_hash,recovery_hash,is_admin)
        VALUES($1,$2,$3,$4,$5) ON CONFLICT DO NOTHING RETURNING profile_id,nickname,username,avatar,is_admin`,
          [id, username, hash, next.stored, ticket.grants_admin],
        );
        if (!result.rows.length) fail(409, 'username_taken');
        return reply(200, {
          ...(await issue(db, id, username, device)),
          ...profile(result.rows[0]),
          recoveryCode: next.plain,
        });
      },
      true,
    );
  }
  if (op === 'login') {
    if (!(await matchesPassword(password, account?.password_hash)) || !account) invalidLogin();
  } else if (op === 'reset') {
    if (!matchesRecovery(body.recoveryCode, account?.recovery_hash) || !account) invalidCode();
    if (await matchesPassword(newPassword, account.password_hash)) fail(400, 'same_password');
  } else if (op === 'setup') {
    if (account?.username || account?.password_hash) fail(409, 'already_setup');
  } else {
    if (!account?.username) fail(403, 'setup_required');
    if (!(await matchesPassword(currentPassword, account.password_hash))) fail(403, 'wrong_password');
    if (op === 'change' && currentPassword === newPassword) fail(400, 'same_password');
  }
  if (!account) unauthorized();
  const id = String(account.id);
  const hash =
    op === 'setup' || op === 'change' || op === 'reset' ? await passwordHash(newPassword ?? password) : null;
  return connection(
    pool,
    async (db) => {
      // Serialize sign-in, password changes, and recovery. A code is consumed
      // exactly once even when two phones submit concurrently.
      const [live] = (
        await db.query(
          'SELECT username,password_hash,recovery_hash,profile_id,nickname,avatar,is_admin FROM tripbook.accounts WHERE id=$1 FOR UPDATE',
          [id],
        )
      ).rows;
      if (!live) unauthorized();
      if (user && token) {
        const auth = await accountFor(db, token);
        if (!auth || auth.account !== id || auth.session !== user.session) unauthorized();
      }
      if (op === 'reset') {
        if (!matchesRecovery(body.recoveryCode, live.recovery_hash)) invalidCode();
      } else if (op === 'setup') {
        if (live.username || live.password_hash) fail(409, 'already_setup');
      } else if (live.password_hash !== account.password_hash) {
        if (op === 'login') invalidLogin();
        fail(403, 'wrong_password');
      }
      if (op === 'login')
        return reply(200, { ...(await issue(db, id, String(live.username), device)), ...profile(live) });
      const next = nextRecovery();
      await db.query(
        `UPDATE tripbook.accounts SET username=COALESCE(username,$2),password_hash=COALESCE($3,password_hash),recovery_hash=$4 WHERE id=$1`,
        [id, op === 'setup' ? username : null, hash, next.stored],
      );
      if (op === 'reset') await db.query('DELETE FROM tripbook.sessions WHERE account=$1', [id]);
      else if (op !== 'recovery' && user)
        await db.query('DELETE FROM tripbook.sessions WHERE account=$1 AND id<>$2', [id, user.session]);
      return reply(200, { ok: true, recoveryCode: next.plain, ...(op === 'setup' ? { username } : {}) });
    },
    true,
  );
}

async function sessions(pool: Connections, op: string, body: Fields, token: Buffer) {
  return connection(
    pool,
    async (db) => {
      const auth = await accountFor(db, token);
      if (!auth) unauthorized();
      const { account, session } = auth;
      if (['profile', 'invite', 'invites', 'cancel'].includes(op))
        return accountSettings(db, account, op, body);
      if (op === 'me') {
        const list = (
          await db.query(
            `SELECT s.id,s.device,s.added,s.expires,a.username,a.profile_id,a.nickname,a.avatar,a.is_admin
        FROM tripbook.sessions s JOIN tripbook.accounts a ON a.id=s.account
        WHERE s.account=$1 AND s.expires>clock_timestamp() ORDER BY added DESC`,
            [account],
          )
        ).rows;
        const here = list.find((s) => s.id === session);
        if (!here) unauthorized();
        return reply(200, {
          account,
          username: here.username,
          ...profile(here),
          needsSetup: !here.username,
          expires: millis(here.expires),
          sessions: list.map((s) => ({
            id: s.id,
            device: s.device,
            current: s.id === session,
            added: millis(s.added),
          })),
        });
      }
      const revoke = op === 'revoke';
      if (revoke && (body.id === session || !/^[-\w]{22}$/.test(body.id))) invalid();
      const result = await db.query('DELETE FROM tripbook.sessions WHERE id=$1 AND account=$2 RETURNING id', [
        revoke ? body.id : session,
        account,
      ]);
      if (!result.rows.length) fail(404, 'not_found');
      return reply(200, { ok: true });
    },
    true,
  );
}
export async function handleAuth(pool: Connections, req: Request): Promise<Response> {
  try {
    const url = new URL(req.url);
    if (url.search) invalid();
    const op = url.pathname.slice('/v1/auth/'.length);
    const path = req.method + ' ' + op;
    if (!Object.hasOwn(paths, path)) fail(404, 'not_found');
    const body = await read(req, paths[path], op === 'register');
    if (op === 'register' && body.probe === 'connection') {
      return await connection(pool, async (db) => {
        await db.query(
          'SELECT a.is_admin, c.remaining FROM tripbook.accounts a, tripbook.registration_codes c LIMIT 0',
        );
        return reply(200, { service: 'tripbook', registration: 'invite' });
      });
    }
    if (['login', 'register', 'reset'].includes(op)) return await credentials(pool, op, body);
    const bearer = /^Bearer ([\w-]{43})$/.exec(req.headers.get('authorization') || '');
    if (!bearer) unauthorized();
    const token = digest(bearer[1]);
    if (op === 'change' || op === 'recovery' || op === 'setup')
      return await credentials(pool, op, body, token);
    return await sessions(pool, op, body, token);
  } catch (e) {
    if (e instanceof Response) return e;
    if ((e as { code?: string })?.code === '23505') return reply(409, { error: 'username_taken' });
    return reply(503, { error: 'auth_unavailable' });
  }
}
