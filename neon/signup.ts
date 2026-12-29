// One-off provisioning on a database owner's workstation. Never bundled in
// the Function or the apps. The API cannot mint an administrator credential.
import { open, realpath } from 'node:fs/promises';
import { dirname, isAbsolute, join, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import { issueInvite } from './registration.ts';

const [kind, path] = process.argv.slice(2);
if (!['--admin', '--member'].includes(kind) || !path || !isAbsolute(path) || !process.env.DATABASE_URL)
  throw Error('请设置 DATABASE_URL 并指定 --admin 或 --member 及仓库外私有文件的绝对路径');
const folder = await realpath(dirname(path));
const repo = await realpath(fileURLToPath(new URL('../', import.meta.url)));
if ((folder + sep).startsWith(repo + sep)) throw Error('请使用仓库外的私人目录');
const admin = kind === '--admin';
const pool = new pg.Pool({
  connectionString: process.env.DATABASE_URL,
  max: 1,
  connectionTimeoutMillis: 10000,
});
try {
  const db = await pool.connect();
  try {
    await db.query('BEGIN');
    if (admin) {
      // Serialize bootstrap attempts and avoid accidentally provisioning a
      // second administrator or invalidating an existing unclaimed code.
      await db.query('LOCK TABLE tripbook.registration_codes IN SHARE ROW EXCLUSIVE MODE');
      const present = await db.query(`SELECT id FROM tripbook.accounts WHERE is_admin
        UNION ALL SELECT id FROM tripbook.registration_codes
          WHERE grants_admin AND remaining>0 AND expires>clock_timestamp() LIMIT 1`);
      if (present.rows.length) throw Error('管理员或有效的管理员注册码已存在');
    }
    const result = await issueInvite(db, null, 30, 1, admin);
    const out = await open(join(folder, path.slice(path.lastIndexOf(sep) + 1)), 'wx', 0o600);
    try {
      const until = new Date(result.expires).toLocaleString('zh-CN', {
        timeZone: 'Asia/Shanghai',
        hour12: false,
      });
      await out.writeFile(
        [
          admin ? '旅行手记 · 首位管理员专用注册码' : '旅行手记 · 单次注册码',
          '',
          result.inviteCode,
          '',
          '仅限一次。北京时间 ' + until + ' 前有效。',
          '在安卓或原 iPhone 网页选择「注册」，输入上方注册码，设置用户名和密码。',
          '注册后另存最新恢复码。其他设备直接使用同一用户名和密码登录。',
          ...(admin ? ['此码会授予注册管理权限，请勿转发。给同行人使用的注册码请在个人中心另行生成。'] : []),
          '',
        ].join('\n'),
      );
      await out.sync();
    } finally {
      await out.close();
    }
    await db.query('COMMIT');
    console.log('单次注册码已存入本机私有文件，未写入日志');
  } catch (e) {
    await db.query('ROLLBACK').catch(() => {});
    throw e;
  } finally {
    db.release();
  }
} catch {
  console.error('注册码未确认签发。请检查现有管理员或有效管理员码、文件路径、连接与权限。');
  process.exitCode = 1;
} finally {
  await pool.end();
}
