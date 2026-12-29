import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { randomBytes } from 'node:crypto';
import { createApi } from './index.ts';
import { createTestPool, createEphemeralPgPool } from './test-pool.ts';
import { issueInvite } from './registration.ts';
import { digest, random } from './protocol.ts';

const pool = await (process.env.TRIPBOOK_EPHEMERAL_POSTGRES === '1'
  ? createEphemeralPgPool()
  : createTestPool());
after(() => pool.end());
const admin = randomBytes(32).toString('base64url');
const trip = { title: '旅行 ☀️', kind: 'custom', plans: [{ entries: [{ amount: 123.45 }] }] };
const input = { trip, device: '安卓' };

function client() {
  const api = createApi(pool);
  return async (action: string, token = '', data?: object, status = 200) => {
    const [method, path] = action.split(' ');
    const headers = new Headers({ 'Content-Type': 'application/json' });
    if (token) headers.set('Authorization', 'Bearer ' + token);
    const response = await api.fetch(
      new Request('https://example.invalid/v1/' + path, {
        method,
        headers,
        body: JSON.stringify(data),
      }),
    );
    assert.equal(response.headers.get('cache-control'), 'no-store');
    const result = response.status === 204 ? {} : await response.json();
    if (status) assert.equal(response.status, status, action + ' ' + (result.error || ''));
    if (response.status >= 400) assert.deepEqual(Object.keys(result), ['error']);
    return { ...result, status: response.status };
  };
}
const credentials = new Map<string, string>();
async function login(username: string, device = '安卓') {
  const route = credentials.has(username) ? 'login' : 'register';
  const password = credentials.get(username) || randomBytes(20).toString('hex');
  const db = await pool.connect();
  let extra = {};
  try {
    if (route === 'register') extra = { inviteCode: (await issueInvite(db, null, 1, 1)).inviteCode };
  } finally {
    db.release();
  }
  const result = await client()('POST auth/' + route, '', { username, password, device, ...extra });
  credentials.set(username, password);
  return result.token as string;
}
async function sql(text: string, args: unknown[] = []) {
  const db = await pool.connect();
  try {
    return (await db.query(text, args)).rows;
  } finally {
    db.release();
  }
}

// Fixtures from the 3.5 database, never created through the 3.6 API.
async function unbound(room = random(), owner = true, viewer = false) {
  if (owner)
    await sql('INSERT INTO tripbook.rooms(id,revision,trip) VALUES($1,1,$2)', [room, JSON.stringify(trip)]);
  const token = random(32);
  await sql(
    `INSERT INTO tripbook.devices(id,room,token,device,owner,viewer)
    VALUES($1,$2,$3,'之前的设备',$4,$5)`,
    [random(), room, digest(token), owner, viewer],
  );
  return { token, room };
}

test('verified account restores administrator access on another device, companion has independent login', async () => {
  const call = client();
  const phone = await login('one'),
    pad = await login('one', '平板'),
    other = await login('other');
  const home = await call('POST cloud/create', phone, input);
  assert.equal(home.role, 'owner');
  const room = home.room;
  await call('GET cloud/list', admin, undefined, 401);
  await call('GET cloud/list', home.token, undefined, 401);
  await call('GET trip', phone, undefined, 401);
  await call('POST cloud/restore', other, { room, device: '陌生人' }, 404);
  const list = await call('GET cloud/list', pad);
  assert.deepEqual(list.rooms, [{ room, title: trip.title, owner: true, role: 'owner', revision: 1 }]);
  assert.equal(list.backups.length, 1);
  assert.equal(list.backups[0].room, room);
  assert.equal(list.backups[0].revision, 1);
  assert.ok(Number.isSafeInteger(list.backups[0].created));
  assert.deepEqual((await call('GET cloud/list', other)).rooms, []);
  const restored = await call('POST cloud/restore', pad, { room, device: '平板' });
  assert.deepEqual(restored.trip, trip);
  assert.equal(restored.owner, true);
  assert.notEqual(restored.token, home.token);
  await pool.migrate();
  const { invite } = await call('POST invite', restored.token, {});
  const guest = await call('POST join', other, { invite, device: '同行人' });
  assert.equal(guest.role, 'editor');
  const next = { ...trip, title: '跨端记账', plans: [{ entries: [{ amount: 98.76 }] }] };
  await call('PUT trip', guest.token, { revision: 1, trip: next });
  assert.deepEqual((await call('GET trip?since=1', home.token)).trip, next);
  const latest = await call('GET cloud/list', phone);
  assert.equal(latest.rooms[0].title, next.title);
  assert.equal(latest.backups[0].revision, 2);
  assert.deepEqual((await call('POST cloud/read', pad, { id: latest.backups[0].id })).trip, next);
  await call('POST cloud/detach', phone, { token: restored.token }, 403);
  const devices = (await call('GET auth/me', phone)).sessions;
  await call('POST auth/revoke', phone, { id: devices.find((x: { current: boolean }) => !x.current).id });
  await call('GET trip', restored.token, undefined, 401);
  await call('GET cloud/list', pad, undefined, 401);
  await call('GET trip', home.token);
  await call('POST auth/logout', phone, {});
  await call('POST invite', home.token, {}, 401);
  await call('GET trip', guest.token);
  const newLogin = await login('one', '新手机');
  const recovered = await call('POST cloud/restore', newLogin, { room, device: '新手机' });
  await call('POST cloud/detach', newLogin, { token: recovered.token });
  await call('GET trip', recovered.token, undefined, 401);
  const again = await call('POST cloud/restore', newLogin, { room, device: '新手机' });
  await call('POST leave', again.token, {});
  await call('GET trip', guest.token, undefined, 401);
  assert.deepEqual((await call('GET cloud/list', newLogin)).rooms, []);
  assert.deepEqual((await call('POST cloud/read', newLogin, { id: list.backups[0].id })).trip, trip);
});

test('legacy owner and guest binding cannot transfer to another account, even across device sessions', async () => {
  const call = client();
  const owner = await login('primary'),
    guest = await login('companion'),
    more = await login('companion', '另一台');
  const old = await unbound();
  const room = old.room;
  const joined = await unbound(room, false, true);
  await call('GET trip', old.token, undefined, 401);
  await call('POST invite', old.token, {}, 401);
  await call('GET devices', old.token, undefined, 401);
  await call('GET trip', joined.token, undefined, 401);
  await call('PUT trip', joined.token, { trip, revision: 1 }, 401);
  await call('POST role', joined.token, { id: 'no', role: 'editor' }, 401);
  await call('POST cloud/bind', '', { token: old.token }, 401);
  await call('POST cloud/bind', owner, { token: admin }, 403);
  for (let i = 0; i < 2; i++) {
    const attached = await call('POST cloud/bind', owner, { token: old.token });
    assert.equal(attached.role, 'owner');
    assert.equal(attached.room, room);
  }
  assert.equal((await call('GET cloud/list', owner)).backups.length, 1);
  await call('POST cloud/bind', guest, { token: old.token }, 409);
  await call('POST cloud/bind', guest, { token: joined.token });
  const second = await call('POST cloud/restore', more, { device: '同行人2', room });
  assert.equal(second.role, 'viewer');
  const { devices } = await call('GET devices', old.token);
  assert.equal(devices.length, 2);
  assert.equal(devices[0].role, 'owner');
  assert.equal(devices[1].role, 'viewer');
  const id = devices[1].id;
  await call('POST role', old.token, { id: devices[0].id, role: 'editor' }, 404);
  await call('POST role', old.token, { id, role: 'owner' }, 400);
  await call('POST invite', old.token, { role: 'owner' }, 400);
  await call('POST role', old.token, { id, role: 'editor' });
  const changed = await call('GET trip?since=1&role=viewer', second.token);
  assert.equal(changed.role, 'editor');
  assert.deepEqual(changed.trip, trip);
  await call('GET trip?since=1&role=editor', joined.token, undefined, 204);
  assert.equal((await call('GET trip?role=viewer', joined.token)).role, 'editor');
  await call('PUT trip', joined.token, { trip, revision: 1 });
  await call('POST role', old.token, { id, role: 'viewer' });
  await call('PUT trip', second.token, { trip, revision: 2 }, 403);
  await call('PUT trip', joined.token, { trip, revision: 2 }, 403);
  assert.equal((await call('GET cloud/list', guest)).rooms[0].role, 'viewer');
  assert.equal((await call('GET cloud/list', guest)).backups.length, 0);
  await call('POST revoke', old.token, { id });
  await call('GET trip', second.token, undefined, 401);
  await call('GET trip', joined.token, undefined, 401);
  await call('POST cloud/restore', guest, { device: '同行人', room }, 404);
  assert.deepEqual((await call('GET cloud/list', more)).rooms, []);
  await call('POST leave', old.token, {});
});

test('role changes for account members, membership leave, expired login and query validation', async () => {
  const call = client();
  const phone = await login('traveler'),
    another = await login('traveler', '二号');
  const old = await call('POST cloud/create', await login('host'), input);
  const { invite } = await call('POST invite', old.token, {});
  const guest = await call('POST join', phone, { invite, device: '一号' });
  const { devices } = await call('GET devices', old.token);
  await call('POST role', old.token, { role: 'viewer', id: devices[1].id });
  await call('PUT trip', guest.token, { revision: 1, trip }, 403);
  await call('GET trip?since=1&role=viewer', guest.token, undefined, 204);
  for (const query of [
    'since=1&role=wrong',
    'since=1&role=viewer&role=editor',
    'since=1&role=editor&bogus=x',
  ])
    await call('GET trip?' + query, guest.token, undefined, 400);
  await call('POST cloud/bind', phone, { token: guest.token });
  const other = await call('POST cloud/restore', another, { room: old.room, device: '二号' });
  await sql('UPDATE tripbook.sessions SET expires=clock_timestamp() WHERE token=$1', [digest(phone)]);
  await call('GET cloud/list', phone, undefined, 401);
  await call('GET trip', guest.token, undefined, 401);
  await call('POST leave', other.token, {});
  assert.deepEqual((await call('GET cloud/list', another)).rooms, []);
  await call('POST leave', old.token, {});
});

test('rollback on backup error, account-private history, prune at 30 and concurrent quota enforcement', async () => {
  const call = client(),
    me = await login('backup'),
    other = await login('else');
  const created = await call('POST cloud/create', me, input);
  await sql("ALTER TABLE tripbook.backups ADD CONSTRAINT reject_history CHECK(title <> 'rollback')");
  await call('PUT trip', created.token, { revision: 1, trip: { title: 'rollback' } }, 500);
  await sql('ALTER TABLE tripbook.backups DROP CONSTRAINT reject_history');
  assert.equal((await call('GET trip', created.token)).revision, 1);
  for (let i = 0; i < 32; i++) await call('POST cloud/backup', me, { trip: { ...trip, title: '手动 ' + i } });
  const { backups } = await call('GET cloud/list', me);
  assert.equal(backups.length, 30);
  assert.equal(backups[0].title, '手动 31');
  assert.equal(backups[29].title, '手动 2');
  assert.equal(backups[0].revision, null);
  const id = backups[0].id;
  await call('POST cloud/read', other, { id }, 404);
  await call('POST cloud/delete', other, { id }, 404);
  await call('POST cloud/delete', me, { id });
  await call('POST cloud/read', me, { id }, 404);
  assert.equal((await call('GET cloud/list', me)).backups.length, 29);
  for (let i = 0; i < 18; i++) await call('POST cloud/create', me, input);
  const race = await Promise.all(Array.from({ length: 6 }, () => call('POST cloud/create', me, input, 0)));
  assert.deepEqual(race.map((r) => r.status).sort(), [200, 422, 422, 422, 422, 422]);
  const end = await call('GET cloud/list', me);
  assert.equal(end.rooms.length, 20);
  assert.equal(end.backups.length, 30);
  const legacy = await unbound();
  await call('POST cloud/bind', me, { token: legacy.token }, 422);
  await call('GET trip', legacy.token, undefined, 401);
  await call('POST cloud/bind', other, { token: legacy.token });
  await call('POST leave', legacy.token, {});
});

test('a concurrent bind has one account winner, a late revoke cannot be bypassed by restoring', async () => {
  const call = client();
  const old = await unbound();
  await call('POST cloud/bind', await login('raceowner'), { token: old.token });
  const guest = await unbound(old.room, false);
  const users = await Promise.all([login('race1'), login('race2')]);
  const attempts = await Promise.all(
    users.map((login) => call('POST cloud/bind', login, { token: guest.token }, 0)),
  );
  assert.deepEqual(attempts.map((r) => r.status).sort(), [200, 409]);
  const winner = users[attempts.findIndex((r) => r.status === 200)];
  const loser = users.find((x) => x !== winner)!;
  await call('POST cloud/restore', loser, { device: '另一台', room: old.room }, 404);
  const { devices } = await call('GET devices', old.token);
  const [restore, remove] = await Promise.all([
    call('POST cloud/restore', winner, { device: '新设备', room: old.room }, 0),
    call('POST revoke', old.token, { id: devices[1].id }),
  ]);
  assert.ok([200, 404].includes(restore.status));
  assert.equal(remove.status, 200);
  if (restore.token) await call('GET trip', restore.token, undefined, 401);
  await call('POST cloud/restore', winner, { device: '新设备', room: old.room }, 404);
  await call('POST leave', old.token, {});
});
