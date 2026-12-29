import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';

// PGlite has one PostgreSQL session. Lease it to one caller for the full transaction.
export async function createTestPool() {
  const db = new PGlite();
  const schema = (await Promise.all(['./auth.sql', './schema.sql'].map(name =>
    readFile(new URL(name, import.meta.url), 'utf8')))).join('\n');
  await db.exec(schema);
  let available = Promise.resolve();
  return {
    async connect() {
      const previous = available;
      let unlock!: () => void;
      available = new Promise<void>((resolve) => {
        unlock = resolve;
      });
      await previous;
      return {
        query: (sql: string, args?: unknown[]) => db.query<Record<string, unknown>>(sql, args),
        release: () => unlock(),
      };
    },
    async end() {
      await available;
      await db.close();
    },
    async migrate() {
      await db.exec(schema);
    },
  };
}

// Optional multi-session test. The cluster has a private Unix socket and no TCP
// listener. Never read DATABASE_URL or mutate an existing developer database.
export async function createEphemeralPgPool() {
  const { fileURLToPath } = await import('node:url');
  const { execFileSync } = await import('node:child_process');
  const { mkdtemp, rm } = await import('node:fs/promises');
  const { default: pg } = await import('pg');
  const root = await mkdtemp('/tmp/tripbook-pg-');
  const data = root + '/db';
  const port = 58210;
  const pool = new pg.Pool({ user: 'tb', database: 'postgres', host: root, port, max: 12, ssl: false });
  let started = false;
  const end = async () => {
    await pool.end();
    if (started) execFileSync('pg_ctl', ['-D', data, 'stop', '-m', 'fast']);
    await rm(root, { recursive: true, force: true });
  };
  const url = 'postgresql://tb@localhost:' + port + '/postgres?host=' + encodeURIComponent(root);
  const migrate = async () => {
    execFileSync(process.execPath, [fileURLToPath(new URL('./migrate.ts', import.meta.url))], {
      env: { ...process.env, DATABASE_URL: url },
    });
  };
  try {
    execFileSync('initdb', [
      '--encoding=UTF8',
      '--locale=C',
      '--auth-local=trust',
      '--auth-host=reject',
      '-D',
      data,
      '-U',
      'tb',
    ]);
    execFileSync('pg_ctl', [
      '-D',
      data,
      '-l',
      root + '/db.log',
      '-o',
      `-k ${root} -p ${port} -c listen_addresses=''`,
      'start',
    ]);
    started = true;
    await migrate();
    return { connect: () => pool.connect(), end, migrate, url };
  } catch (error) {
    await end();
    throw error;
  }
}
