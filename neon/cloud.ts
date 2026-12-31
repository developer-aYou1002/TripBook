// Device tokens authenticate travel requests. Account tokens authenticate the
// personal library only. Neither token can be substituted for the other.
import { accountFor } from './auth.ts';
import { type DB, type Row, type Operation, reply, fail, digest, random, unauthorized } from './protocol.ts';

type Session = { account: string; session: string };
const MAX_OWNED = 20;
const MAX_HISTORY = 30;
const ok = () => reply(200, { ok: true });
const title = (trip: unknown) => {
  const name = JSON.parse(String(trip)).title;
  return typeof name === 'string'
    ? [...name.slice(0, 320)].slice(0, 160).join('').replace(/\p{C}/gu, '')
    : '';
};

// A device with a session is valid only as long as BOTH its login and its
// account membership are valid. An expired login never falls back to guest.
const access = `tripbook.devices d
  LEFT JOIN tripbook.sessions s ON s.id=d.session AND s.expires>clock_timestamp()
  LEFT JOIN tripbook.memberships m ON m.room=d.room AND m.account=s.account`;
// Unbound pre-3.6 grants are only accepted by cloud/bind inside a login.
const allowed = 'm.id IS NOT NULL';
const effective = `COALESCE(m.role, CASE WHEN d.owner THEN 'owner' WHEN d.viewer THEN 'viewer' ELSE 'editor' END)`;

async function issue(
  db: DB,
  room: unknown,
  device: unknown,
  role: string,
  revision: number,
  session: string,
) {
  const token = random(32);
  const owner = role === 'owner';
  // A repeated restore from this same session rotates its one credential.
  // Each additional login receives its own independent credential.
  await db.query(
    `INSERT INTO tripbook.devices(id,room,device,owner,token,session,viewer) VALUES($1,$2,$3,$4,$5,$6,$7)
      ON CONFLICT(session,room) DO UPDATE SET token=excluded.token,device=excluded.device,
      owner=excluded.owner,viewer=excluded.viewer,added=clock_timestamp()`,
    [random(), room, device, owner, digest(token), session, role === 'viewer'],
  );
  return { room, token, owner, revision, role };
}

// Order locks by room first, then the owner's account. Serialize creation and
// retention across different devices and different rooms for the same account.
async function lockAccount(db: DB, account: string, newOwner = false) {
  await db.query('SELECT id FROM tripbook.accounts WHERE id=$1 FOR NO KEY UPDATE', [account]);
  if (newOwner) {
    const [counts] = (
      await db.query("SELECT count(*) AS n FROM tripbook.memberships WHERE account=$1 AND role='owner'", [
        account,
      ])
    ).rows;
    if (Number(counts.n) >= MAX_OWNED) fail(422, 'room_limit');
  }
}

async function backup(db: DB, account: string, trip: unknown, room?: unknown, revision?: number) {
  await lockAccount(db, account);
  await db.query(
    'INSERT INTO tripbook.backups(id,account,room,revision,title,trip) VALUES($1,$2,$3,$4,$5,$6)',
    [random(), account, room ?? null, revision ?? null, title(trip), trip],
  );
  await db.query(
    `DELETE FROM tripbook.backups WHERE id IN (
       SELECT id FROM tripbook.backups WHERE account=$1 ORDER BY seq DESC OFFSET $2)`,
    [account, MAX_HISTORY],
  );
}

async function enroll(db: DB, account: string, room: unknown, role: string, device: unknown) {
  if (role === 'owner') await lockAccount(db, account, true);
  await db.query('INSERT INTO tripbook.memberships(id,room,account,role,device) VALUES($1,$2,$3,$4,$5)', [
    random(),
    room,
    account,
    role,
    device,
  ]);
}

async function create(db: DB, body: Row, user: Session) {
  const room = random();
  await db.query('INSERT INTO tripbook.rooms(id,revision,trip,title) VALUES($1,1,$2,$3)', [
    room,
    body.trip,
    title(body.trip),
  ]);
  await enroll(db, user.account, room, 'owner', body.device);
  await backup(db, user.account, body.trip, room, 1);
  return reply(200, await issue(db, room, body.device, 'owner', 1, user.session));
}

async function library(db: DB, op: Operation, token: Buffer, body: Row) {
  const user = await accountFor(db, token);
  if (!user) unauthorized();
  const { account, session } = user;
  switch (op) {
    case 'GET /v1/cloud/list': {
      const { rows: rooms } = await db.query(
        `SELECT r.id AS room,r.title,r.revision,m.role FROM tripbook.memberships m
         JOIN tripbook.rooms r ON r.id=m.room WHERE m.account=$1 ORDER BY m.added DESC,m.id`,
        [account],
      );
      const { rows: backups } = await db.query(
        `SELECT id,title,room,revision,floor(extract(epoch FROM created)*1000) AS created
         FROM tripbook.backups WHERE account=$1 ORDER BY seq DESC`,
        [account],
      );
      return reply(200, {
        rooms: rooms.map((r) => ({ ...r, revision: Number(r.revision), owner: r.role === 'owner' })),
        backups: backups.map((b) => ({
          ...b,
          created: Number(b.created),
          revision: b.revision === null ? null : Number(b.revision),
        })),
      });
    }
    case 'POST /v1/cloud/create':
      return create(db, body, user);
    case 'POST /v1/cloud/backup':
      await backup(db, account, body.trip);
      return ok();
    case 'POST /v1/cloud/read': {
      const [b] = (
        await db.query('SELECT trip FROM tripbook.backups WHERE account=$1 AND id=$2', [account, body.id])
      ).rows;
      if (!b) fail(404, 'not_found');
      return reply(200, { trip: JSON.parse(String(b.trip)) });
    }
    case 'POST /v1/cloud/delete':
      if (
        !(
          await db.query('DELETE FROM tripbook.backups WHERE account=$1 AND id=$2 RETURNING id', [
            account,
            body.id,
          ])
        ).rows.length
      )
        fail(404, 'not_found');
      return ok();
    case 'POST /v1/cloud/detach':
      if (
        !(
          await db.query('DELETE FROM tripbook.devices WHERE token=$1 AND session=$2 RETURNING id', [
            digest(String(body.token)),
            session,
          ])
        ).rows.length
      )
        fail(403, 'forbidden');
      return ok();
    case 'POST /v1/cloud/restore': {
      const [room] = (
        await db.query(
          `SELECT id,revision,trip FROM tripbook.rooms WHERE id=$1 AND EXISTS
          (SELECT 1 FROM tripbook.memberships WHERE room=$1 AND account=$2) FOR UPDATE`,
          [body.room, account],
        )
      ).rows;
      // An owner could have revoked this account while we waited for the lock.
      const [member] = (
        await db.query('SELECT role FROM tripbook.memberships WHERE room=$1 AND account=$2', [
          body.room,
          account,
        ])
      ).rows;
      if (!room || !member) fail(404, 'not_found');
      const grant = await issue(
        db,
        room.id,
        body.device,
        String(member.role),
        Number(room.revision),
        session,
      );
      return reply(200, { ...grant, trip: JSON.parse(String(room.trip)) });
    }
    case 'POST /v1/cloud/bind': {
      const credential = digest(String(body.token));
      const [r] = (
        await db.query(
          `SELECT id,revision,trip FROM tripbook.rooms WHERE id=(
          SELECT room FROM tripbook.devices WHERE token=$1) FOR UPDATE`,
          [credential],
        )
      ).rows;
      if (!r) fail(403, 'forbidden');
      const [d] = (
        await db.query(
          `SELECT d.device,d.session,${effective} AS role FROM ${access}
         WHERE d.room=$1 AND d.token=$2 AND (d.session IS NULL OR ${allowed}) FOR UPDATE OF d`,
          [r.id, credential],
        )
      ).rows;
      if (!d) fail(403, 'forbidden');
      const role = String(d.role);
      const result = { room: r.id, owner: role === 'owner', role };
      if (d.session === session) return reply(200, result); // retry after lost response
      if (
        d.session ||
        (await db.query('SELECT id FROM tripbook.memberships WHERE room=$1 AND account=$2', [r.id, account]))
          .rows.length
      )
        fail(409, 'already_bound');
      await enroll(db, account, r.id, role, d.device);
      await db.query('UPDATE tripbook.devices SET session=$1 WHERE token=$2', [session, credential]);
      await db.query('UPDATE tripbook.rooms SET title=$1 WHERE id=$2', [title(r.trip), r.id]);
      if (result.owner) await backup(db, account, r.trip, r.id, Number(r.revision));
      return reply(200, result);
    }
    default:
      fail(404, 'not_found');
  }
}

async function removeAccount(db: DB, room: unknown, account: unknown) {
  await db.query(
    `DELETE FROM tripbook.devices d USING tripbook.sessions s
    WHERE d.session=s.id AND d.room=$1 AND s.account=$2`,
    [room, account],
  );
  await db.query('DELETE FROM tripbook.memberships WHERE room=$1 AND account=$2', [room, account]);
}

async function manage(db: DB, op: Operation, body: Row, room: unknown) {
  if (op === 'POST /v1/invite') {
    const invite = random();
    await db.query(
      `INSERT INTO tripbook.invites(room,digest,expires,viewer) VALUES($1,$2,clock_timestamp()+interval '900 seconds',$3)
       ON CONFLICT(room) DO UPDATE SET digest=excluded.digest,expires=excluded.expires,viewer=excluded.viewer`,
      [room, digest(invite), body.role === 'viewer'],
    );
    return reply(200, { invite, expiresIn: 900 });
  }
  if (op === 'GET /v1/devices') {
    // Keep accounts visible to their owner even when all sessions are offline.
    const { rows } = await db.query(
      `SELECT id,device,role FROM (
         SELECT id,device,added,CASE WHEN owner THEN 'owner' WHEN viewer THEN 'viewer' ELSE 'editor' END AS role
           FROM tripbook.devices WHERE room=$1 AND session IS NULL
         UNION ALL SELECT m.id, COALESCE(a.nickname, m.device) || ' · 账号',m.added,m.role
           FROM tripbook.memberships m JOIN tripbook.accounts a ON a.id=m.account WHERE m.room=$1
       ) members ORDER BY (role='owner') DESC,added,id`,
      [room],
    );
    return reply(200, { devices: rows.map((m) => ({ ...m, owner: m.role === 'owner' })) });
  }
  const [target] = (
    await db.query("SELECT account FROM tripbook.memberships WHERE room=$1 AND id=$2 AND role<>'owner'", [
      room,
      body.id,
    ])
  ).rows;
  if (op === 'POST /v1/role') {
    if (target) {
      await db.query('UPDATE tripbook.memberships SET role=$1 WHERE room=$2 AND account=$3', [
        body.role,
        room,
        target.account,
      ]);
    } else if (
      !(
        await db.query(
          'UPDATE tripbook.devices SET viewer=$1 WHERE room=$2 AND id=$3 AND NOT owner AND session IS NULL RETURNING id',
          [body.role === 'viewer', room, body.id],
        )
      ).rows.length
    )
      fail(404, 'no_guest');
  } else if (op === 'POST /v1/revoke') {
    if (target) await removeAccount(db, room, target.account);
    else if (
      !(
        await db.query(
          'DELETE FROM tripbook.devices WHERE room=$1 AND id=$2 AND NOT owner AND session IS NULL RETURNING id',
          [room, body.id],
        )
      ).rows.length
    )
      fail(404, 'no_guest');
    await db.query('DELETE FROM tripbook.invites WHERE room=$1', [room]);
  } else fail(404, 'not_found');
  return ok();
}

export async function execute(
  db: DB,
  op: Operation,
  token: Buffer,
  body: Row,
  since: number,
  role: string | null,
) {
  if (op === 'GET /v1/health') {
    await db.query('SELECT 1 FROM tripbook.rooms, tripbook.devices, tripbook.invites LIMIT 0');
    return reply(200, { service: 'tripbook', protocol: 1 });
  }
  if (op.includes('/v1/cloud/')) return library(db, op, token, body);
  if (op === 'POST /v1/create') unauthorized();
  if (op === 'GET /v1/trip') {
    // Legacy clients get the exact protocol 1 body. A role change alone also
    // wakes up a new client without creating a spurious itinerary revision.
    const [row] = (
      await db.query(
        `SELECT r.revision,${effective} AS role,
       CASE WHEN r.revision<>$2 OR ($3::text IS NOT NULL AND ${effective}<>$3) THEN r.trip END AS trip
       FROM ${access} JOIN tripbook.rooms r ON r.id=d.room WHERE d.token=$1 AND ${allowed}`,
        [token, since, role],
      )
    ).rows;
    if (!row) unauthorized();
    return row.trip === null
      ? reply(204)
      : reply(200, {
          revision: Number(row.revision),
          trip: JSON.parse(String(row.trip)),
          ...(role ? { role: row.role } : {}),
        });
  }
  // Acquire the room lock before any dependent row. A second check below
  // covers invitations consumed or credentials revoked while waiting.
  if (op === 'POST /v1/join') {
    const user = await accountFor(db, token);
    if (!user) unauthorized();
    if (typeof body.invite !== 'string') fail(401, 'invalid_invite');
    const code = digest(body.invite);
    const [row] = (
      await db.query(
        `SELECT id,revision,trip FROM tripbook.rooms WHERE id=(
        SELECT room FROM tripbook.invites WHERE digest=$1) FOR UPDATE`,
        [code],
      )
    ).rows;
    if (!row) fail(401, 'invalid_invite');
    const [invite] = (
      await db.query(
        'DELETE FROM tripbook.invites WHERE room=$1 AND digest=$2 AND expires>clock_timestamp() RETURNING viewer',
        [row.id, code],
      )
    ).rows;
    if (!invite) fail(401, 'invalid_invite');
    const prior = await db.query('SELECT 1 FROM tripbook.memberships WHERE account=$1 AND room=$2', [
      user.account,
      row.id,
    ]);
    if (prior.rows.length) fail(409, 'already_bound');
    const role = invite.viewer ? 'viewer' : 'editor';
    await enroll(db, user.account, row.id, role, body.device);
    const grant = await issue(db, row.id, body.device, role, Number(row.revision), user.session);
    return reply(200, { ...grant, trip: JSON.parse(String(row.trip)) });
  }
  const [lock] = (
    await db.query(
      `SELECT id,revision,CASE WHEN $2 THEN trip END AS previous FROM tripbook.rooms
       WHERE id=(SELECT room FROM tripbook.devices WHERE token=$1) FOR UPDATE`,
      [token, op === 'PUT /v1/trip' && (!body.hasJournal || !body.hasPlanLock)],
    )
  ).rows;
  if (!lock) unauthorized();
  const room = lock.id;
  const [member] = (
    await db.query(
      `SELECT ${effective} AS role,m.account FROM ${access}
     WHERE d.room=$1 AND d.token=$2 AND ${allowed} FOR UPDATE OF d`,
      [room, token],
    )
  ).rows;
  if (!member) unauthorized();
  if (op === 'PUT /v1/trip') {
    if (member.role === 'viewer') fail(403, 'forbidden');
    // Check the locked revision before guarding fields that older clients
    // cannot round-trip. Missing planLock is never an explicit unlock.
    if (Number(lock.revision) !== body.revision) fail(409, 'conflict');
    if (lock.previous != null) {
      const old = JSON.parse(String(lock.previous));
      if ((!body.hasJournal && Object.hasOwn(old, 'journal')) ||
          (!body.hasPlanLock && Object.hasOwn(old, 'planLock'))) fail(409, 'upgrade_required');
    }
    const [row] = (
      await db.query(
        `UPDATE tripbook.rooms SET revision=revision+1, trip=$1, title=$2 WHERE id=$3 AND revision=$4
       RETURNING revision`,
        [body.trip, title(body.trip), room, body.revision],
      )
    ).rows;
    if (!row) fail(409, 'conflict');
    const revision = Number(row.revision);
    const [owner] = (
      await db.query("SELECT account FROM tripbook.memberships WHERE room=$1 AND role='owner'", [room])
    ).rows;
    if (owner) await backup(db, String(owner.account), body.trip, room, revision);
    return reply(200, { revision });
  }
  if (op === 'POST /v1/leave') {
    if (member.role === 'owner') await db.query('DELETE FROM tripbook.rooms WHERE id=$1', [room]);
    else if (member.account) await removeAccount(db, room, member.account);
    else await db.query('DELETE FROM tripbook.devices WHERE token=$1', [token]);
    return ok();
  }
  if (member.role !== 'owner') fail(403, 'forbidden');
  return manage(db, op, body, room);
}
