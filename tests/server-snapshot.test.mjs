import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {createTestPool} from '../neon/test-pool.ts';
import {seal,snapshot,openSnapshot,newKey,restore} from '../deploy/windows-server/snapshot.mjs';
const {PGlite}=createRequire(new URL('../neon/package.json',import.meta.url))('@electric-sql/pglite');
test('encrypted relational backup preserves exact values and refuses an occupied target',async()=>{
 const pool=await createTestPool(), c=await pool.connect(), dest=new PGlite();
 try{
  await c.query("insert into tripbook.accounts (id,username,created,recovery_hash) values ('a','测试用户','2025-01-01 01:02:03.123456+08',decode('00ff','hex'))");
  await c.query("insert into tripbook.rooms (id,revision,trip) values ('r',9007199254740991,'[1, 2]')");
  await c.query("insert into tripbook.memberships (id,account,room,role,device) values ('m','a','r','owner','安卓')");
  await c.query("insert into tripbook.backups (id,account,title,trip) values ('b','a','旅程','{}')");
  const original=await snapshot(c), key=newKey(), buf=seal(original,key);
  assert.throws(()=>openSnapshot(buf,newKey()));
  const damaged=Buffer.from(buf); damaged[damaged.length-1]^=1;
  assert.throws(()=>openSnapshot(damaged,key));
  const copy=openSnapshot(buf,key);
  const target={query:(sql,args)=>args||!sql.includes(';')?dest.query(sql,args):dest.exec(sql)};
  await restore(target,copy);
  assert.deepEqual((await snapshot(target)).payload,original.payload);
  await assert.rejects(restore(target,copy),/nonempty/);
  assert.equal((await dest.query("insert into tripbook.accounts(id) values ('next') returning profile_id")).rows[0].profile_id,10002);
 }finally{c.release();await pool.end();await dest.close()}
});
