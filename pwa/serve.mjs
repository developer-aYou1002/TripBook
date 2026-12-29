// Node 24+. For private loopback tests only. No Neon connection, disk database
// or fallback credentials. Restarting this preview discards all shared trips.
import {createServer} from 'node:http';
import {Readable} from 'node:stream';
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
// Only this loopback preview uses an in-memory fake inbox. The deployed
// entry point never imports serve.mjs or accepts a test code.
const code = process.env.TRIPBOOK_TEST_OTP;
if (code && !/^\d{6}$/.test(code)) throw Error('测试验证码必须是 6 位数字');
const sent = new Set();
const localMail = {
  async send(email) {
    if(!code) throw new Error('Preview inbox disabled');
    sent.add(email);
    // No outbound mail or cooldown in the disposable local preview.
    const conn=await db.connect();
    try{await conn.query('DELETE FROM tripbook.auth_limits')}finally{conn.release()}
  },
  async verify(email, value) {
    return code && code === value && sent.delete(email) ? 'test:'+email : null;
  }
};
const site = createSite(createApi(db,admin,localMail),bundle);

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
