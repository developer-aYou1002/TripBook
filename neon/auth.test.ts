import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { createApi } from './index.ts';
import { createTestPool, createEphemeralPgPool } from './test-pool.ts';
import { digest, random } from './protocol.ts';

const pool = await (process.env.TRIPBOOK_EPHEMERAL_POSTGRES === '1'
  ? createEphemeralPgPool()
  : createTestPool());
after(() => pool.end());
const api = createApi(pool, random(32));
const device = '安卓';
async function call(route: string, data: object | null, token = '', status = 200) {
  const headers = new Headers({ 'Content-Type': 'application/json' });
  if (token) headers.set('Authorization', 'Bearer ' + token);
  const res = await api.fetch(
    new Request('https://example.invalid/v1/' + route, {
      method: data ? 'POST' : 'GET',
      headers,
      body: data ? JSON.stringify(data) : undefined,
    }),
  );
  assert.equal(res.headers.get('cache-control'), 'no-store');
  const obj = await res.json();
  if (status) assert.equal(res.status, status, route + ' ' + (obj.error || ''));
  if (res.status >= 400) assert.deepEqual(Object.keys(obj), ['error']);
  return { ...obj, status: res.status };
}
async function sql(text: string, args: unknown[] = []) {
  const db = await pool.connect();
  try {
    return (await db.query(text, args)).rows;
  } finally {
    db.release();
  }
}
test('registration, username identity, no OTP, secrets never echoed or stored as plaintext', async () => {
  const password = random(21),
    username = '青鸟_Day-1',
    data = { password, username, device };
  await call('auth/send', {}, '', 404);
  await call('auth/verify', {}, '', 404);
  for (const name of ['ab', '-_--', 'a@b.invalid', '老 用户', 'u'.repeat(25)]) {
    const e = await call('auth/register', { ...data, username: name }, '', 400);
    assert.equal(e.error, 'invalid_username');
  }
  await call('auth/register', { ...data, password: 'short' }, '', 400);
  await call('auth/register', { ...data, password: ' '.repeat(12) }, '', 400);
  await call('auth/register', { ...data, password: 'x'.repeat(5000) }, '', 413);
  await call('auth/register', { ...data, admin: true }, '', 400);
  const a = await call('auth/register', { ...data, username: ' ' + username + ' ' });
  assert.ok(a.account && a.username === username && a.expires > Date.now());
  assert.equal(a.token.length, 43);
  assert.match(a.recoveryCode, /^[A-Z0-9]{4}(-[A-Z0-9]{4}){7}$/);
  const [row] = await sql(
    'SELECT username,email,password_hash,recovery_hash FROM tripbook.accounts WHERE id=$1',
    [a.account],
  );
  assert.equal(row.email, null);
  assert.ok(String(row.password_hash).startsWith('argon2id-v1$'));
  assert.ok(!JSON.stringify(row).includes(password) && !JSON.stringify(row).includes(a.recoveryCode));
  assert.equal(
    (await call('auth/register', { ...data, username: username.toUpperCase() }, '', 409)).error,
    'username_taken',
  );
  const err = await call('auth/login', { ...data, password: random(23) }, '', 401);
  assert.equal(err.error, 'invalid_credentials');
  assert.equal((await call('auth/login', { ...data, username: 'unused_name' }, '', 401)).error, err.error);
  const b = await call('auth/login', { ...data, username: username.toLowerCase(), device: 'iPhone' });
  assert.ok(a.account === b.account && b.token !== a.token && !b.recoveryCode);
  const me = await call('auth/me', null, b.token);
  assert.ok(me.sessions.length === 2 && !me.needsSetup && me.username === username);
  assert.ok(!/token|email|recovery|password/i.test(JSON.stringify(me)));
  const guest = await call('auth/register', { ...data, username: '旅人2' });
  const id = me.sessions.find((s: { current: boolean }) => !s.current).id;
  await call('auth/revoke', { id }, guest.token, 404);
  await call('auth/revoke', { id }, b.token);
  await call('auth/me', null, a.token, 401);
  await call('auth/logout', {}, b.token);
  await call('auth/me', null, b.token, 401);
  await sql("UPDATE tripbook.sessions SET expires=clock_timestamp()-interval '1 minute' WHERE account=$1", [
    guest.account,
  ]);
  await call('auth/me', null, guest.token, 401);
});
test('change keeps this login, reset revokes sessions, one recovery winner, preserves grants and snapshots', async () => {
  const username = 'Travel-35',
    password = ' ' + random(22) + ' ',
    next = random(17),
    final = random(19);
  const a = await call('auth/register', { username, password, device });
  const b = await call('auth/login', { username, password, device: '平板' });
  const trip = { title: '云端测试', kind: 'custom', plans: [{ entries: [{ title: '车票', amount: 85 }] }] };
  const home = await call('cloud/create', { device, trip }, a.token);
  const { room } = home;
  const second = await call('cloud/restore', { room, device: '平板' }, b.token);
  const ticket = await call('invite', { role: 'viewer' }, home.token);
  const guest = await call('join', { invite: ticket.invite, device: '旅伴' });
  await call('auth/recovery', { currentPassword: random(18) }, a.token, 403);
  const code = (await call('auth/recovery', { currentPassword: password }, a.token)).recoveryCode;
  assert.ok(code !== a.recoveryCode);
  const reset = (recoveryCode: string, status: number) =>
    call('auth/reset', { username, recoveryCode, newPassword: final }, '', status);
  await reset(a.recoveryCode, 401);
  await call('auth/change', { currentPassword: random(22), newPassword: next }, a.token, 403);
  await call('auth/change', { currentPassword: password, newPassword: password }, a.token, 400);
  const change = await call('auth/change', { currentPassword: password, newPassword: next }, a.token);
  assert.ok(change.recoveryCode !== code);
  await reset(code, 401);
  await call('auth/me', null, b.token, 401);
  await call('auth/me', null, a.token);
  await call('auth/login', { username, password, device }, '', 401);
  await call('trip', null, second.token, 401);
  await call('trip', null, home.token);
  const mixed = change.recoveryCode.replaceAll('-', ' ').toLowerCase();
  const results = await Promise.all([reset(mixed, 0), reset(mixed, 0)]);
  assert.deepEqual(results.map((r) => r.status).sort(), [200, 401]);
  assert.ok(results.some((r) => r.recoveryCode && r.recoveryCode !== change.recoveryCode));
  await reset(mixed, 401);
  await call('auth/me', null, a.token, 401);
  await call('trip', null, home.token, 401);
  await call('trip', null, guest.token);
  await call('auth/login', { username, password: next, device }, '', 401);
  const newLogin = await call('auth/login', { username, password: final, device });
  assert.equal(newLogin.account, a.account);
  const { rooms, backups } = await call('cloud/list', null, newLogin.token);
  assert.ok(rooms.length === 1 && rooms[0].owner && backups.length === 1);
  const restored = await call('cloud/restore', { room, device }, newLogin.token);
  assert.ok(restored.owner);
  assert.deepEqual(restored.trip, trip);
  assert.deepEqual((await call('cloud/read', { id: backups[0].id }, newLogin.token)).trip, trip);
});
test('3.4 sessions set credentials without changing owner, history or granting aliases', async () => {
  const account = random(32),
    token = random(32),
    email = 'legacy@example.invalid';
  await sql('INSERT INTO tripbook.accounts(id,email) VALUES($1,$2)', [account, email]);
  await sql(
    "INSERT INTO tripbook.sessions(id,account,token,device,expires) VALUES($1,$2,$3,$4,now()+interval '1 day')",
    [random(), account, digest(token), device],
  );
  const { room } = await call('cloud/create', { trip: { title: '原来的云旅行' }, device }, token);
  await pool.migrate();
  assert.equal((await call('auth/me', null, token)).needsSetup, true);
  const data = { username: '已有账号', password: random(19) };
  await call('auth/setup', data, '', 401);
  await call('auth/setup', { ...data, username: '青鸟_Day-1' }, token, 409);
  const update = await call('auth/setup', data, token);
  assert.ok(update.recoveryCode);
  await call('auth/setup', data, token, 409);
  const relog = await call('auth/login', { ...data, device: '新手机' });
  assert.equal(relog.account, account);
  assert.equal((await call('cloud/list', null, relog.token)).rooms[0].room, room);
  assert.equal((await call('auth/me', null, token)).needsSetup, false);
  assert.equal((await sql('SELECT email FROM tripbook.accounts WHERE id=$1', [account]))[0].email, email);
});
test('persisted request limit applies across app instances', async () => {
  const username = '需冷却',
    data = { username, device, password: random(22) };
  await sql(
    "INSERT INTO tripbook.auth_limits(bucket,count,expires) VALUES($1,10,now()+interval '1 minute')",
    [digest('login:' + username)],
  );
  await call('auth/login', data, '', 429);
  await sql("UPDATE tripbook.auth_limits SET expires=now()-interval '1 minute' WHERE bucket=$1", [
    digest('login:' + username),
  ]);
  await call('auth/login', data, '', 401);
});
