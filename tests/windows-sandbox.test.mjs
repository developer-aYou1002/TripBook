import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Socket } from 'node:net';
import { PGlite } from '../neon/node_modules/@electric-sql/pglite/dist/index.js';
import { createSandbox } from '../deploy/windows-probe/sandbox.mjs';

const denied = { message: '本地旅行服务自检失败' };

test('fixed probes use in-memory TripBook with no network or persisted data', async t => {
  const network = t.mock.method(Socket.prototype, 'connect', () => { throw Error('unexpected connection'); });
  const original = PGlite.prototype.query;
  let database;
  let interrupt = false;
  const statements = [];
  t.mock.method(PGlite.prototype, 'query', async function (query, args) {
    database = this;
    statements.push(query);
    if (interrupt && query.startsWith('SELECT trip FROM tripbook.rooms')) {
      interrupt = false;
      throw Error('private database detail');
    }
    return original.call(this, query, args);
  });

  const sandbox = await createSandbox();
  t.after(() => sandbox.close());
  const [health, registration, write] = await Promise.all([
    sandbox.health(), sandbox.registration(), sandbox.roundtrip(),
  ]);
  assert.deepEqual(health, { service: 'tripbook', protocol: 1 });
  assert.deepEqual(registration, { service: 'tripbook', registration: 'invite' });
  assert.deepEqual(write, { ok: true });
  assert.ok(statements.some(s => s.includes('tripbook.devices')));
  assert.ok(statements.some(s => s.includes('tripbook.registration_codes')));
  assert.ok(statements.some(s => s.startsWith('INSERT INTO tripbook.rooms')));

  const empty = async () => {
    const { rows } = await original.call(database,
      'SELECT id FROM tripbook.rooms UNION ALL SELECT id FROM tripbook.accounts UNION ALL SELECT id FROM tripbook.registration_codes');
    assert.deepEqual(rows, []);
  };
  await empty();
  interrupt = true;
  await assert.rejects(sandbox.roundtrip(), denied);
  await empty();
  assert.deepEqual(await sandbox.roundtrip(), { ok: true });
  await empty();
  assert.equal(statements.filter(s => s === 'ROLLBACK').length, 3);

  const pending = sandbox.registration();
  const closing = sandbox.close();
  assert.deepEqual(await pending, registration);
  await Promise.all([closing, sandbox.close()]);
  for (const action of [sandbox.health, sandbox.registration, sandbox.roundtrip]) {
    await assert.rejects(action(), denied);
  }
  assert.equal(network.mock.callCount(), 0);
});
