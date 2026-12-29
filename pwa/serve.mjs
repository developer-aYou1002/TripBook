// Node 24+. For private loopback tests only. No Neon connection, disk database
// or fallback credentials. Restarting this preview discards all shared trips.
import {createServer} from 'node:http';
import {Readable} from 'node:stream';
import {digest,random} from '../neon/protocol.ts';
import {createApi} from '../neon/index.ts';
import {createTestPool} from '../neon/test-pool.ts';
import {createSite} from './site.mjs';
import {packAssets} from './package.mjs';

const port = Number(process.env.PORT ?? 8999);
if (!Number.isInteger(port) || port < 0 || port > 65535) throw Error('PORT 端口错误');
const admin = process.env.TRIPBOOK_ADMIN || '';
if (!/^[a-zA-Z0-9_-]{32,256}$/.test(admin)) throw Error('请为本机测试设置独立的 TRIPBOOK_ADMIN');
const bundle = packAssets();
const db = await createTestPool();
// Optional fixture for a private, ephemeral, loopback-only test database.
const invitation = process.env.TRIPBOOK_TEST_INVITE;
if (invitation) {
  if (!/^[A-Z0-9]{20}$/.test(invitation)) throw Error('本机测试注册码格式错误');
  const client=await db.connect();
  try {
    await client.query(`INSERT INTO tripbook.registration_codes(id,digest,expires,remaining,grants_admin)
      VALUES($1,$2,clock_timestamp()+interval '1 day',10,true)`,[random(),digest(invitation)]);
  } finally { client.release(); }
}
const site = createSite(createApi(db),bundle);

const server = createServer(async (req,res) => {
  try {
    const origin = 'http://127.0.0.1:'+server.address().port;
    const host = req.headers.host;
    if (![origin.slice(7),'localhost:'+server.address().port].includes(host) ||
        !req.url.startsWith('/') || req.url.startsWith('//')) {
      res.writeHead(400).end();
      return;
    }
    const init = {method:req.method,headers:req.headers};
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      init.body = Readable.toWeb(req);
      init.duplex = 'half';
    }
    const out = await site.fetch(new Request(origin+req.url,init));
    res.writeHead(out.status,Object.fromEntries(out.headers));
    res.end(out.body ? Buffer.from(await out.arrayBuffer()) : undefined);
  } catch {
    if (!res.headersSent) res.writeHead(500,{'Cache-Control':'no-store'});
    res.end();
  }
});
server.listen(port,'127.0.0.1',()=>{
  console.log('TripBook '+bundle.build+' • 临时测试数据 http://127.0.0.1:'+server.address().port+'/');
});
function close() {
  server.close(()=>void db.end());
}
process.once('SIGINT', close);
process.once('SIGTERM', close);
