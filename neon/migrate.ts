import { readFile } from 'node:fs/promises';
import pg from 'pg';

// DATABASE_URL must point to the intended TripBook branch, never a client setting.
const connectionString = process.env.DATABASE_URL;
if (!connectionString) throw new Error('未配置 DATABASE_URL');
const db = new pg.Client({ connectionString, connectionTimeoutMillis: 10000 });
try {
  await db.connect();
  await db.query(await readFile(new URL('./auth.sql', import.meta.url), 'utf8'));
  await db.query(await readFile(new URL('./schema.sql', import.meta.url), 'utf8'));
  console.log('TripBook PostgreSQL 表结构就绪');
} catch {
  console.error('数据库初始化失败，请核实目标分支、连接与建表权限');
  process.exitCode = 1;
} finally {
  await db.end();
}
