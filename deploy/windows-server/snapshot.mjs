// A TripBook-only logical archive. Never execute SQL or identifiers supplied by a file.
import {createCipheriv,createDecipheriv,randomBytes,createHash} from 'node:crypto';
import {gzipSync,gunzipSync} from 'node:zlib';
import {readFile} from 'node:fs/promises';

const tables = {
  accounts:'id', registration_codes:'id', sessions:'id', auth_limits:'bucket',
  rooms:'id', devices:'id', invites:'room', memberships:'id', backups:'id'
};
const sequences = ['accounts_profile_id_seq','backups_seq_seq'];
const magic = Buffer.from('TripBook-Win/1\n');
const max = 256 * 1024 * 1024;
export const newKey = () => randomBytes(32).toString('base64url');
function material(key) {
  if (!/^[a-zA-Z0-9_-]{43}$/.test(key) || Buffer.from(key,'base64url').toString('base64url') !== key)
    throw Error('key');
  return Buffer.from(key,'base64url');
}
export function seal(snapshot,key) {
  const iv=randomBytes(12), cipher=createCipheriv('aes-256-gcm',material(key),iv);
  const raw=Buffer.from(JSON.stringify(snapshot));
  if(raw.length>max)throw Error('size');
  cipher.setAAD(magic);
  return Buffer.concat([magic,iv,cipher.update(gzipSync(raw)),cipher.final(),cipher.getAuthTag()]);
}
export function openSnapshot(data,key) {
  if (!data.subarray(0,magic.length).equals(magic)||data.length>max+1048576)throw Error('file');
  const i=magic.length+12;
  const decipher=createDecipheriv('aes-256-gcm',material(key),data.subarray(magic.length,i));
  decipher.setAAD(magic);
  decipher.setAuthTag(data.subarray(-16));
  const raw=Buffer.concat([decipher.update(data.subarray(i,-16)),decipher.final()]);
  const s=JSON.parse(gunzipSync(raw,{maxOutputLength:max}));
  if (s.version!==1 || s.digest!==fingerprint(s.payload)) throw Error('version');
  return s;
}
function fingerprint(payload){return createHash('sha256').update(JSON.stringify(payload)).digest('hex')}
async function collect(db) {
  await db.query("SET LOCAL TIME ZONE 'UTC'"); await db.query("SET LOCAL bytea_output='hex'"); await db.query("SET LOCAL datestyle='ISO, YMD'");
  const query=async sql=>(await db.query(sql)).rows;
  const schema=await query("SELECT table_name, column_name,udt_name FROM information_schema.columns WHERE table_schema='tripbook' ORDER BY table_name COLLATE \"C\",column_name COLLATE \"C\"");
  const seen=[...new Set(schema.map(r=>r.table_name))].sort();
  if (seen.join()!==Object.keys(tables).sort().join()) throw Error('unexpected schema');
  const contents={};
  for(const [table,id] of Object.entries(tables)) {
    // Keep exact PostgreSQL text for bytea, timestamp microseconds, JSON text and bigint.
    const sort=id==='bucket' ? id : id+' COLLATE "C"';
    const rows=await query('SELECT to_jsonb(t)::text AS data FROM tripbook.'+table+' AS t ORDER BY '+sort);
    contents[table]=rows.map(r=>r.data);
  }
  const counters={};
  for(const name of sequences) {
    const [r]=await query('SELECT last_value::text,is_called FROM tripbook.'+name);
    counters[name]=r;
  }
  return {schema,contents,counters};
}
export async function snapshot(db) {
  await db.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
  try {
    const payload=await collect(db);
    return {version:1,created:new Date().toISOString(),digest:fingerprint(payload),payload};
  } finally { await db.query('ROLLBACK'); }
}
export function counts(s) {
  return Object.fromEntries(Object.keys(tables).map(name=>[name,s.payload.contents[name].length]));
}
// Management summary only. Leave the v1 archive and its nine
// table counts unchanged. Never copy event text or a deleted bill into status.
export function journalCounts(s) {
  let rooms=0,events=0;
  for(const row of s.payload.contents.rooms) {
    try {
      const log=JSON.parse(JSON.parse(row).trip)?.journal;
      if(log?.version!==1||!Array.isArray(log.events))continue;
      rooms++;events+=log.events.length;
    } catch { /* An opaque legacy trip remains archived byte-for-byte. */ }
  }
  return {rooms,events};
}
// Used only on a newly initialized cluster. No merge, replacement or cleanup of existing data.
export async function restore(db,s) {
  if (s.version!==1 || s.digest!==fingerprint(s.payload)) throw Error('digest');
  await db.query('BEGIN');
  try {
    if ((await db.query("SELECT 1 FROM pg_namespace WHERE nspname='tripbook'")).rows.length) throw Error('nonempty');
    for(const file of ['auth.sql','schema.sql']){
      const ddl=await readFile(new URL('../../neon/'+file,import.meta.url),'utf8');
      await db.query(ddl.replace(/^BEGIN;\s*$/m,'').replace(/COMMIT;\s*$/,''));
    }
    const fresh=await collect(db);
    if(JSON.stringify(fresh.schema)!==JSON.stringify(s.payload.schema))throw Error('schema');
    for(const name of Object.keys(tables)){
      for(const row of s.payload.contents[name]){
        await db.query('INSERT INTO tripbook.'+name+' OVERRIDING SYSTEM VALUE SELECT * FROM jsonb_populate_record(NULL::tripbook.'+name+',$1::jsonb)',[row]);
      }
    }
    for(const name of sequences){
      const {last_value,is_called}=s.payload.counters[name];
      await db.query("SELECT setval('tripbook."+name+"',$1::bigint,$2::boolean)",[last_value,is_called]);
    }
    if(fingerprint(await collect(db))!==s.digest)throw Error('verify');
    await db.query('COMMIT');
  } catch(e){await db.query('ROLLBACK');throw e}
}
