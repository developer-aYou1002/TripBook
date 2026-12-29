// Account registration codes are independent of both recovery credentials and
// travel invitations. Only the local provisioning CLI can grant an admin role.
import { randomBytes } from 'node:crypto';
import { digest, invalid, fail, random, reply, type DB, type Row } from './protocol.ts';

const alphabet = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
const avatars = ['sea', 'mountain', 'sun', 'train', 'tent', 'plane'];
export function profile(row: Row) {
  return {
    profileId: String(row.profile_id),
    nickname: row.nickname || row.username || '',
    avatar: row.avatar,
    isAdmin: row.is_admin === true,
  };
}
function time(value: unknown) {
  return new Date(String(value)).getTime();
}
export async function issueInvite(db: DB, issuer: string | null, days: number, uses: number, admin = false) {
  const code = Array.from(randomBytes(20), (n) => alphabet[n & 31]).join('');
  const [created] = (
    await db.query(
      `INSERT INTO tripbook.registration_codes(id,digest,issuer,expires,remaining,grants_admin)
     VALUES($1,$2,$3,clock_timestamp()+$4::integer*interval '1 day',$5,$6) RETURNING id,expires,remaining`,
      [random(), digest(code), issuer, days, uses, admin],
    )
  ).rows;
  return { ...created, expires: time(created.expires), inviteCode: code.match(/.{4}/g)!.join('-') };
}

export function registrationDigest(input: string) {
  const code = input.replace(/[-\s]/g, '').toUpperCase();
  if (!/^[A-Z0-9]{20}$/.test(code)) fail(403, 'invalid_invite_code');
  return digest(code);
}

export async function accountSettings(db: DB, account: string, op: string, body: Record<string, string>) {
  if (op === 'profile') {
    const nickname = body.nickname.trim().normalize('NFC');
    if (
      !nickname ||
      [...nickname].length > 24 ||
      /[\p{Cc}\p{Cs}\p{Cf}\p{Zl}\p{Zp}]/u.test(nickname) ||
      !avatars.includes(body.avatar)
    )
      fail(400, 'invalid_profile');
    const [updated] = (
      await db.query(
        `UPDATE tripbook.accounts SET nickname=$2, avatar=$3 WHERE id=$1
       RETURNING profile_id,nickname,avatar,is_admin,username`,
        [account, nickname, body.avatar],
      )
    ).rows;
    return reply(200, profile(updated));
  }
  const [issuer] = (
    await db.query('SELECT id FROM tripbook.accounts WHERE id=$1 AND is_admin FOR NO KEY UPDATE', [account])
  ).rows;
  if (!issuer) fail(403, 'forbidden');
  if (op === 'cancel') {
    if (!/^[-\w]{22}$/.test(body.id)) invalid();
    const result = await db.query(
      'DELETE FROM tripbook.registration_codes WHERE id=$1 AND issuer=$2 RETURNING id',
      [body.id, account],
    );
    if (!result.rows.length) fail(404, 'not_found');
    return reply(200, { ok: true });
  }
  const rows = (
    await db.query(
      `SELECT id,expires,remaining FROM tripbook.registration_codes WHERE issuer=$1 AND remaining>0
     AND expires>clock_timestamp() ORDER BY created DESC`,
      [account],
    )
  ).rows;
  if (op === 'invites') return reply(200, { invites: rows.map((r) => ({ ...r, expires: time(r.expires) })) });
  if (op !== 'invite' || !/^([1-9]|[12]\d|30)$/.test(body.days) || !/^([1-9]|10)$/.test(body.uses)) invalid();
  if (rows.length >= 50) fail(429, 'rate_limited');
  await db.query('DELETE FROM tripbook.registration_codes WHERE remaining=0 OR expires<=clock_timestamp()');
  return reply(200, await issueInvite(db, account, Number(body.days), Number(body.uses)));
}
