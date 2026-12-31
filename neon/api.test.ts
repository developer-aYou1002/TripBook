import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { digest, random } from './protocol.ts';
import { createApi } from './index.ts';
import { createTestPool, createEphemeralPgPool } from './test-pool.ts';

const pool = await (process.env.TRIPBOOK_EPHEMERAL_POSTGRES === '1'
  ? createEphemeralPgPool()
  : createTestPool());
after(() => pool.end());
async function session() {
  const id = random(32),
    token = random(32);
  await sql('INSERT INTO tripbook.accounts(id,username) VALUES ($1,$2)', [id, random()]);
  await sql(
    `INSERT INTO tripbook.sessions(id,account,token,device,expires)
    VALUES($1,$2,$3,'test',now()+interval '1 day')`,
    [random(), id, digest(token)],
  );
  return token;
}
const admin = await session(),
  companion = await session();
const initial = { kind: 'custom', title: '汕头 → 南澳 🌊', bills: [{ cents: 1337 }] };
const input = { device: '安卓', trip: initial };
type Payload = Record<string, unknown> | string;

function client() {
  const api = createApi(pool);
  return async (methodPath: string, token = '', data?: Payload, status = 200) => {
    const [method, path] = methodPath.split(' ');
    const headers = new Headers();
    if (token) headers.set('Authorization', 'Bearer ' + token);
    if (data !== undefined) headers.set('Content-Type', 'application/json; charset=utf-8');
    const response = await api.fetch(
      new Request('https://example.invalid/v1/' + path, {
        method,
        headers,
        body: typeof data === 'string' ? data : JSON.stringify(data),
      }),
    );
    assert.equal(response.headers.get('cache-control'), 'no-store');
    const raw = await response.text();
    if (status) assert.equal(response.status, status, methodPath + ' ' + raw.slice(0, 80));
    if (response.status === 204) assert.equal(raw, '');
    const obj = raw ? JSON.parse(raw) : {};
    if (response.status >= 400) assert.deepEqual(Object.keys(obj), ['error']);
    if (response.status === 429) assert.equal(response.headers.get('retry-after'), '2');
    return { status: response.status, ...obj };
  };
}

async function sql(text: string, args: unknown[] = []) {
  const db = await pool.connect();
  try {
    return (await db.query(text, args)).rows;
  } finally {
    db.release();
  }
}

test('fresh install, repeat migration, two clients, room isolation, revocation and leave', async () => {
  const a = client(),
    b = client();
  assert.deepEqual(await a('GET health'), { status: 200, service: 'tripbook', protocol: 1 });
  await a('POST create', 'wrong', input, 401);
  await a('POST create', admin, input, 401);
  await a('POST cloud/create', '', input, 401);
  await a('GET trip', admin, undefined, 401);
  const { token, owner, revision, room } = await a('POST cloud/create', admin, input);
  assert.ok(owner && room && revision === 1 && token.length === 43);
  await pool.migrate();
  const { invite, expiresIn } = await a('POST invite', token, {});
  assert.ok(invite.length === 22 && expiresIn === 900);
  await b('POST join', '', { invite, device: '苹果' }, 401);
  await b('POST join', token, { invite, device: '苹果' }, 401);
  await b('POST join', admin, { invite, device: '苹果' }, 409);
  const guest = await b('POST join', companion, { invite, device: '苹果' });
  assert.notEqual(guest.token, token);
  assert.equal(guest.room, room);
  assert.equal(guest.owner, false);
  assert.deepEqual(guest.trip, initial);
  await b('GET devices', guest.token, undefined, 403);
  await b('POST invite', guest.token, {}, 403);
  await b('POST revoke', guest.token, { id: 'other' }, 403);
  await a('GET trip?since=1', token, undefined, 204);
  const trip = { ...initial, title: '🌙 夜游', bills: [{ cents: 1500 }] };
  assert.equal((await b('PUT trip', guest.token, { revision, trip })).revision, 2);
  await a('PUT trip', token, { revision, trip: initial }, 409);
  assert.deepEqual(await a('GET trip?since=1', token), { status: 200, revision: 2, trip });
  const { devices } = await a('GET devices', token);
  assert.deepEqual(devices, [
    { id: devices[0].id, device: '安卓 · 账号', owner: true, role: 'owner' },
    { id: devices[1].id, device: '苹果 · 账号', owner: false, role: 'editor' },
  ]);
  const other = await a('POST cloud/create', admin, input);
  const id = devices[1].id;
  await a('POST revoke', other.token, { id }, 404);
  await a('POST revoke', token, { id: devices[0].id }, 404);
  const pending = await a('POST invite', token, {});
  await a('POST revoke', token, { id });
  await b('POST join', companion, { invite: pending.invite, device: '苹果' }, 401);
  await b('GET trip', guest.token, undefined, 401);
  await b('PUT trip', guest.token, { revision: 2, trip }, 401);
  const join = async () =>
    b('POST join', companion, { invite: (await a('POST invite', token, {})).invite, device: '新客' });
  const one = await join();
  await b('POST leave', one.token, {});
  await b('GET trip', one.token, undefined, 401);
  const two = await join();
  await a('POST leave', token, {});
  await a('GET trip', token, undefined, 401);
  await b('GET trip', two.token, undefined, 401);
  await a('GET trip?since=1', other.token, undefined, 204);
  await a('POST leave', other.token, {});
});

test('one-use invitations, replacement, expiry and rollback after device failure', async () => {
  const call = client();
  const { token, room } = await call('POST cloud/create', admin, input);
  const code = async () => (await call('POST invite', token, {})).invite;
  const join = (invite: string, status = 200) =>
    call('POST join', companion, { device: '同伴', invite }, status);
  const old = await code(),
    next = await code();
  await join(old, 401);
  await sql('UPDATE tripbook.invites SET expires=clock_timestamp() WHERE room=$1', [room]);
  await join(next, 401);
  const fresh = await code();
  await sql("ALTER TABLE tripbook.devices ADD CONSTRAINT reject_test CHECK(device <> '同伴')");
  assert.equal((await join(fresh, 500)).error, 'storage_error');
  await sql('ALTER TABLE tripbook.devices DROP CONSTRAINT reject_test');
  await join(fresh);
  await join(fresh, 401);
  await call('POST leave', token, {});
});

test('concurrent requests have one invite winner and one write winner', async () => {
  const call = client();
  const { token } = await call('POST cloud/create', admin, input);
  const { invite } = await call('POST invite', token, {});
  async function race(action: (i: number) => Promise<{ status: number }>, loser: number) {
    const responses = await Promise.all(Array.from({ length: 10 }, (_, i) => action(i)));
    assert.deepEqual(responses.map((r) => r.status).sort(), [200, ...Array(9).fill(loser)]);
  }
  await race((i) => call('POST join', companion, { invite, device: '苹果' + i }, 0), 401);
  await race((i) => call('PUT trip', token, { revision: 1, trip: { winner: i } }, 0), 409);
  await call('GET trip?since=2', token, undefined, 204);
  await call('POST leave', token, {});
});

test('malformed requests, query allowlist, byte limits and throttling', async () => {
  const call = client();
  await call('GET missing', '', undefined, 404);
  for (const bad of [
    '',
    'null',
    '[]',
    '{}{}',
    { ...input, role: 'owner' },
    { ...input, trip: [] },
    { ...input, device: 'a\0b' },
    { ...input, device: '鱼'.repeat(65) },
  ]) {
    await call('POST cloud/create', admin, bad, 400);
  }
  const { token } = await call('POST cloud/create', admin, input);
  for (const query of ['since=1&since=2', 'token=fake', 'since=-1', 'since=1.2']) {
    await call('GET trip?' + query, token, undefined, 400);
  }
  await call('PUT trip', token, { revision: 0, trip: {} }, 400);
  await call('POST invite', token, ' '.repeat(4097), 413);
  await call('POST cloud/create', admin, ' '.repeat((6 << 20) + 1), 413);
  const text = 'a'.repeat((5 << 20) - Buffer.byteLength(JSON.stringify({ title: '海' }))) + '海';
  await call('PUT trip', token, { revision: 1, trip: { title: text + 'x' } }, 413);
  await call('PUT trip', token, { revision: 1, trip: { title: text } });
  assert.equal((await call('GET trip', token)).trip.title, text);
  await call('POST leave', token, {});
  const bad = client();
  for (let i = 0; i < 30; i++) await bad('POST create', 'wrong', input, 401);
  await bad('POST create', 'wrong', input, 429);
  await bad('GET health');
});

test('failed database never returns private error text', async () => {
  const unavailable = createApi({
    connect: async () => {
      throw new Error('database private diagnostic');
    },
  });
  const response = await unavailable.fetch(new Request('https://example.invalid/v1/health'));
  assert.equal(response.status, 500);
  assert.deepEqual(await response.json(), { error: 'storage_error' });
});

test('a token revoked while the request body is arriving cannot write', async () => {
  const send = client();
  const { token } = await send('POST cloud/create', admin, input);
  const { invite } = await send('POST invite', token, {});
  const guest = await send('POST join', companion, { invite, device: '浏览器' });
  const { devices } = await send('GET devices', token);
  // Release the upload's preflight lease, then force revocation before the write transaction.
  let first = true;
  const paused = createApi({
    connect: async () => {
      if (first) first = false;
      else await send('POST revoke', token, { id: devices[1].id });
      return pool.connect();
    },
  });
  const overwritten = { ...initial, title: '不应生效' };
  const response = await paused.fetch(
    new Request('https://example.invalid/v1/trip', {
      method: 'PUT',
      headers: { Authorization: 'Bearer ' + guest.token, 'Content-Type': 'application/json' },
      body: JSON.stringify({ revision: 1, trip: overwritten }),
    }),
  );
  assert.equal(response.status, 401);
  assert.deepEqual((await send('GET trip', token)).trip, initial);
  await send('POST leave', token, {});
});

if ('url' in pool) {
  const database = pool.url;
  test('production fetch adapter reaches a schema created by the migration command', async () => {
    const { execFileSync } = await import('node:child_process');
    const run = `
      import api from './index.ts';
      const health=await api.fetch(new Request('https://example.invalid/v1/health'));
      if (health.status!==200 || (await health.json()).protocol!==1) process.exit(1);
      process.exit(0);
    `;
    execFileSync(process.execPath, ['--input-type=module', '-e', run], {
      cwd: new URL('.', import.meta.url),
      env: { ...process.env, DATABASE_URL: database },
    });
  });
}

test('3.7 journals survive offline catch-up, conflicting writers, backups and device replacement', async () => {
  const call = client();
  const { token, room } = await call('POST cloud/create', admin, input);
  const { invite } = await call('POST invite', token, {});
  const guest = await call('POST join', companion, { invite, device: 'iPhone' });
  const old = { ...initial, title: '升级前' };
  await call('PUT trip', token, { revision: 1, trip: old });
  const bill = { id: 'bus', title: '车票', amount: 18.5, day: 0, payer: 0, category: 'transport' };
  const remove = {
    id: '0123456789abcdef1234', at: Date.now(), who: '甲', text: '删除车票', type: 'delete', plan: 0, bill, ref: bill.id, slot: '计划 A',
  };
  const next = { ...old, journal: { version: 1, events: [remove] } };
  await call('PUT trip', guest.token, { revision: 2, trip: next });
  assert.equal((await call('PUT trip', token, { revision: 2, trip: old }, 409)).error, 'conflict');
  assert.equal((await call('PUT trip', token, { revision: 3, trip: old }, 409)).error, 'upgrade_required');
  await call('PUT trip', token, { revision: 3, trip: old, hasJournal: true }, 400);
  assert.deepEqual(await call('GET trip?since=2', token), { status: 200, revision: 3, trip: next });
  await pool.migrate();
  const archives = (await call('GET cloud/list', admin)).backups.filter((r: {room: string}) => r.room === room);
  assert.equal(archives.length, 3);
  assert.deepEqual((await call('POST cloud/read', admin, { id: archives[0].id })).trip, next);
  assert.deepEqual((await call('POST cloud/read', admin, { id: archives[1].id })).trip, old);
  const replacement = await call('POST cloud/restore', admin, { device: '新手机', room });
  assert.deepEqual(replacement.trip, next);

  // Same revision, two writers. The loser must fetch and merge before retry.
  const candidates = ['甲', '乙'].map((who, i) => ({
    ...next, plans: [{entries: [{...bill, id: 'meal-' + i, amount: [80,35][i]}]}],
    journal: { version: 1, events: [remove, {
      id: String(i).repeat(20), at: remove.at + i + 1, who, text: '新增餐费', type: 'add', plan: 0,
    }] },
  }));
  const race = await Promise.all([replacement.token, guest.token].map((key, i) =>
    call('PUT trip', key, { revision: 3, trip: candidates[i] }, 0),
  ));
  assert.deepEqual(race.map((r) => r.status).sort(), [200, 409]);
  const winner = race.findIndex((r) => r.status === 200);
  assert.deepEqual((await call('GET trip', replacement.token)).trip, candidates[winner]);
  const combined = {
    ...next, plans: [{entries: candidates.flatMap(t => t.plans[0].entries)}],
    journal: { version: 1, events: [remove, ...candidates.map(t => t.journal.events[1])] },
  };
  await call('PUT trip', winner ? replacement.token : guest.token, { revision: 4, trip: combined });
  assert.deepEqual((await call('GET trip', guest.token)).trip, combined);
  await call('POST leave', replacement.token, {});
});

test('journal validation applies to create, backup and PUT without advancing the revision', async () => {
  const call = client();
  const event = { id: 'f'.repeat(20), at: Date.now(), who: '🌊'.repeat(24), text: '看海'.repeat(120),
    type: 'resolve', plan: 7 };
  const events = Array.from({length: 120}, (_, i) => ({...event, id: String(i).padStart(20, '0')}));
  const full = { ...initial, journal: { version: 1, events } };
  const { token } = await call('POST cloud/create', admin, { ...input, trip: full });
  await call('POST cloud/backup', admin, { trip: { ...full, kind: 'nanao' } }, 400);
  const island = { ...initial, kind: 'nanao', journal: { version: 1, events: [{...event, plan: 1}] } };
  await call('POST cloud/backup', admin, { trip: island });
  const bad = { ...initial, journal: null };
  await call('POST cloud/create', admin, { ...input, trip: bad }, 400);
  await call('POST cloud/backup', admin, { trip: bad }, 400);
  for (const journal of [
    null, 1, {version: 2, events: []}, {version: 1}, {version: 1, events: [...events, event]},
    {version: 1, events: [event, event]},
    ...[null, {...event, id: '-'}, {...event, at: 0}, {...event, at: 1.5}, {...event, who: ''},
      {...event, who: event.who + 'A'}, {...event, text: event.text + 'B'}, {...event, plan: 8},
      {...event, ref: '1'.repeat(81)}, {...event, type: 'wrong'}, {...event, type: 'delete', bill: {}},
      {...event, type: 'delete', slot: 'A', bill: []}, {...event, who: '   '}, {...event, text: ''},
    ].map(row => ({version: 1, events: [row]})),
  ]) await call('PUT trip', token, { revision: 1, trip: { ...initial, journal } }, 400);
  assert.deepEqual(await call('GET trip', token), { status: 200, revision: 1, trip: full });
  await call('POST leave', token, {});
});

test('shared selection survives joins, conflicting writers, explicit unlock and device recovery', async () => {
  const call = client();
  const plans = [{ title: '南线', entries: [] }, { title: '北线', entries: [{ amount: 296 }] }];
  const legacy = { ...initial, plans, journal: { version: 1, events: [] } };
  const { token, room } = await call('POST cloud/create', admin, { ...input, trip: legacy });
  const lockB = { ...legacy, planLock: '1' };
  await call('PUT trip', token, { revision: 1, trip: lockB });
  const { invite } = await call('POST invite', token, {});
  const editor = await call('POST join', companion, { invite, device: '同行手机' });
  assert.deepEqual(editor.trip, lockB);
  const observer = await call('POST join', await session(), {
    invite: (await call('POST invite', token, { role: 'viewer' })).invite, device: '只读手机',
  });
  const lockA = { ...legacy, planLock: '0' };
  await call('PUT trip', observer.token, { revision: 2, trip: lockA }, 403);
  assert.equal((await call('PUT trip', token, { revision: 1, trip: legacy }, 409)).error, 'conflict');
  assert.equal((await call('PUT trip', token, { revision: 2, trip: legacy }, 409)).error, 'upgrade_required');
  await call('PUT trip', token, { revision: 2, trip: legacy, hasPlanLock: true }, 400);
  const noJournal = { ...initial, plans, planLock: '1' };
  assert.equal((await call('PUT trip', editor.token, { revision: 2, trip: noJournal }, 409)).error, 'upgrade_required');
  await call('PUT trip', editor.token, { revision: 2, trip: lockA });
  assert.deepEqual((await call('GET trip?since=2', observer.token)).trip, lockA);
  const unlocked = { ...legacy, planLock: 'none' };
  await call('PUT trip', token, { revision: 3, trip: unlocked });
  assert.equal((await call('PUT trip', editor.token, { revision: 4, trip: legacy }, 409)).error, 'upgrade_required');
  const saved = (await call('GET cloud/list', admin)).backups.filter((b: { room: string }) => b.room === room);
  assert.equal(saved.length, 4);
  assert.deepEqual((await call('POST cloud/read', admin, { id: saved[2].id })).trip, lockB);
  const restored = await call('POST cloud/restore', admin, { room, device: '新机' });
  assert.deepEqual(restored.trip, unlocked);
  await call('POST leave', restored.token, {});
});

test('lock keys are scoped to trip type, plan count and all snapshot write paths', async () => {
  const call = client();
  const island = { kind: 'nanao', planLock: 'B', data: { A: {}, B: { entries: [{ amount: 29600 }] } } };
  const { token } = await call('POST cloud/create', admin, { ...input, trip: island });
  await call('POST cloud/backup', admin, { trip: { ...initial, plans: [{}], planLock: 'none' } });
  await call('POST cloud/backup', admin, { trip: { ...initial, plans: Array(8).fill({}), planLock: '7' } });
  await call('POST cloud/backup', admin, { trip: { ...island, planLock: '1' } }, 400);
  await call('POST cloud/create', admin, { ...input, trip: { ...initial, plans: [{}], planLock: '0' } }, 400);
  for (const trip of [
    ...[null, ['A'], {}, 'b', '0', 0, '', false].map(planLock => ({ ...island, planLock })),
    ...['A', 'B', 1, '-1', '01', '2', '8', ' 1'].map(planLock => ({ ...initial, plans: [{}, {}], planLock })),
    { ...initial, plans: [{}, null], planLock: '1' },
    { ...initial, plans: Array(9).fill({}), planLock: '8' },
    { ...initial, planLock: '0' },
  ]) await call('PUT trip', token, { revision: 1, trip }, 400);
  assert.deepEqual(await call('GET trip', token), { status: 200, revision: 1, trip: island });
  await call('PUT trip', token, { revision: 1, trip: { ...island, planLock: 'A' } });
  const unlocked = { ...island, planLock: 'none' };
  await call('PUT trip', token, { revision: 2, trip: unlocked });
  assert.deepEqual((await call('GET trip', token)).trip, unlocked);
  await call('POST leave', token, {});
});
