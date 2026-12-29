// Passwordless, server-to-server email verification. No provider credential,
// login code or session token is ever included in a trip or in the public app.
import { createHash, randomBytes } from 'node:crypto';
type Row = Record<string, unknown>;
interface DB {
  query(sql: string, args?: unknown[]): Promise<{ rows: Row[] }>;
  release(destroy?: boolean): void;
}
interface Pool { connect(): Promise<DB> }
export interface OtpProvider {
  send(email: string): Promise<void>;
  verify(email: string, code: string): Promise<string | null>;
}
const hash = (value: string) => createHash('sha256').update(value).digest();
const random = (size: number) => randomBytes(size).toString('base64url');
const object = (x: unknown): x is Row => !!x && typeof x === 'object' && !Array.isArray(x);

function response(status: number, data: Row) {
  const headers = new Headers({'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});
  if(status===429) headers.set('Retry-After','60');
  return Response.json(data,{status,headers});
}
function reject(status: number, error: string): never {
  throw response(status,{error});
}

export async function accountFor(db: DB, digest: Buffer): Promise<{account:string,session:string}|null> {
  const [row] = (await db.query(
    'SELECT id,account FROM tripbook.sessions WHERE token=$1 AND expires>clock_timestamp()', [digest]
  )).rows;
  return row ? {account:String(row.account), session:String(row.id)} : null;
}

function neonProvider(): OtpProvider {
  // Never use Host/Origin/client input to decide where to forward an email or OTP.
  const api = process.env.TRIPBOOK_AUTH_URL || '';
  const origin = process.env.TRIPBOOK_ORIGIN || '';
  if (!/^https:\/\/[a-z0-9.-]+\.neonauth\.[a-z0-9.-]+\.neon\.tech\/[a-zA-Z0-9_-]+\/auth$/.test(api)
      || !/^https:\/\/[a-z0-9.-]+(:[0-9]+)?$/.test(origin)) reject(503,'auth_unavailable');
  async function post(path:string, data: Row) {
    const r = await fetch(api+'/'+path, {
      method:'POST',redirect:'error',signal:AbortSignal.timeout(12000),
      headers:{'content-type':'application/json',origin},body:JSON.stringify(data)
    });
    const body:unknown = await r.json();
    if (!object(body)) reject(503,'auth_unavailable');
    if (r.status===429 || body.code==='TOO_MANY_ATTEMPTS') reject(429,'rate_limited');
    if(!r.ok) {
      if(path==='sign-in/email-otp' && [400,401,422].includes(r.status)) reject(401,'invalid_code');
      reject(503,'auth_unavailable');
    }
    return body;
  }
  return {
    async send(email) {
      const result=await post('email-otp/send-verification-otp',{email,type:'sign-in'});
      if(result.success!==true) reject(503,'auth_unavailable');
    },
    async verify(email,otp) {
      const {user}=await post('sign-in/email-otp',{email,otp});
      if(!object(user) || user.emailVerified!==true || typeof user.id!=='string' || !user.id ||
         typeof user.email!=='string' || user.email.toLowerCase()!==email) return null;
      return user.id;
    }
  };
}

async function limited(db: DB, key:string, max:number, seconds:number) {
  const [row]=(await db.query(`INSERT INTO tripbook.auth_limits(bucket,count,expires)
    VALUES($1,1,clock_timestamp()+$2::integer*interval '1 second')
    ON CONFLICT(bucket) DO UPDATE SET
      count=CASE WHEN auth_limits.expires<=clock_timestamp() THEN 1 ELSE auth_limits.count+1 END,
      expires=CASE WHEN auth_limits.expires<=clock_timestamp() THEN excluded.expires ELSE auth_limits.expires END
    RETURNING count`,[hash(key),seconds])).rows;
  if(!row || Number(row.count)>max) reject(429,'rate_limited');
}

async function read(req: Request, keys: string[]): Promise<Row> {
  if(req.method==='GET') return {};
  if(!/^application\/json(?:\s*;|$)/i.test(req.headers.get('content-type')||'')) reject(400,'invalid_request');
  const reader=req.body?.getReader();
  const chunks:Uint8Array[]=[];
  let size=0;
  if(reader) for(;;) {
    const data=await reader.read();
    if(data.done) break;
    if((size+=data.value.byteLength)>2048) {
      void reader.cancel().catch(()=>{});
      reject(413,'too_large');
    }
    chunks.push(data.value);
  }
  let body:unknown;
  try{body=JSON.parse(Buffer.concat(chunks).toString('utf8')||'{}')}
  catch{reject(400,'invalid_request')}
  if(!object(body)||Object.keys(body).length!==keys.length ||
     !keys.every(k=>typeof body[k]==='string')) reject(400,'invalid_request');
  return body;
}
async function connection<T>(pool:Pool,work:(db:DB)=>Promise<T>) {
  const db=await pool.connect();
  try{return await work(db)}finally{db.release()}
}
async function login(pool:Pool,req:Request,send:boolean,provider?:OtpProvider) {
  const body=await read(req,send?['email']:['email','code','device']);
  const email=String(body.email).trim().toLowerCase();
  const code=String(body.code);
  const device=String(body.device).trim();
  if(email.length>254 || !/^[^@\s\p{Cc}\p{Cs}]{1,64}@[^@\s\p{Cc}\p{Cs}]+\.[^@\s\p{Cc}\p{Cs}]+$/u.test(email)
      ||(!send && (!/^\d{6}$/.test(code)||!device||[...device].length>64||/[\p{Cc}\p{Cs}]/u.test(device))))
    reject(400,'invalid_request');
  const otp = provider || neonProvider();
  await connection(pool,async db=>{
    if(send){
      await limited(db,'send:global',30,60);
      await limited(db,'send:'+email,1,60);
      await limited(db,'hour:'+email,6,3600);
    }else{
      await limited(db,'verify:global',120,60);
      await limited(db,'verify:'+email,8,300);
    }
    await db.query('DELETE FROM tripbook.auth_limits WHERE expires<=clock_timestamp()');
  });
  // Never hold a pooled database connection while waiting for the mail provider.
  if(send){
    await otp.send(email);
    return response(200,{ok:true});
  }
  const verified=await otp.verify(email,code);
  if(!verified)reject(401,'invalid_code');
  // Bind to the provider user, never to an address supplied by the caller alone.
  const account=hash('tripbook:otp:'+verified).toString('base64url');
  const token=random(32);
  return connection(pool,async db=>{
    await db.query('DELETE FROM tripbook.sessions WHERE expires<=clock_timestamp()');
    await db.query(`INSERT INTO tripbook.accounts(id,email) VALUES($1,$2)
      ON CONFLICT(id) DO UPDATE SET email=excluded.email`,[account,email]);
    const [result]=(await db.query(`INSERT INTO tripbook.sessions(id,account,token,device,expires)
      VALUES($1,$2,$3,$4,clock_timestamp()+interval '90 days')
      RETURNING expires`,[random(16),account,hash(token),device])).rows;
    return response(200,{account,email,token,expires:new Date(String(result.expires)).getTime()});
  });
}
export async function handleAuth(pool:Pool,req:Request,provider?:OtpProvider):Promise<Response> {
  try{
    const url=new URL(req.url);
    if(url.search) reject(400,'invalid_request');
    const op=req.method+' '+url.pathname;
    if(op==='POST /v1/auth/send'||op==='POST /v1/auth/verify')
      return await login(pool,req,op.endsWith('/send'),provider);
    if(!['GET /v1/auth/me','POST /v1/auth/logout','POST /v1/auth/revoke'].includes(op))
      reject(404,'not_found');
    const bearer=/^Bearer ([\w-]{43})$/.exec(req.headers.get('authorization')||'');
    if(!bearer) reject(401,'unauthorized');
    const revoke=op.endsWith('revoke');
    const body=await read(req,revoke?['id']:[]);
    return await connection(pool,async db=>{
      const auth=await accountFor(db,hash(bearer[1]));
      if(!auth) reject(401,'unauthorized');
      const {account,session}=auth;
      if(req.method==='GET'){
        const sessions=(await db.query(`SELECT s.id,s.device,s.added,s.expires,a.email
          FROM tripbook.sessions s JOIN tripbook.accounts a ON a.id=s.account
          WHERE s.account=$1 AND s.expires>clock_timestamp() ORDER BY added DESC`,[account])).rows;
        const here=sessions.find(s=>s.id===session);
        if(!here)reject(401,'unauthorized');
        return response(200,{account,email:here.email,expires:new Date(String(here.expires)).getTime(),
          sessions:sessions.map(s=>({id:s.id,device:s.device,current:s.id===session,added:new Date(String(s.added)).getTime()}))});
      }
      if(revoke && (body.id===session||!/^[-\w]{22}$/.test(String(body.id)))) reject(400,'invalid_request');
      const result=await db.query('DELETE FROM tripbook.sessions WHERE id=$1 AND account=$2 RETURNING id',
        [revoke?body.id:session,account]);
      if(!result.rows.length)reject(404,'not_found');
      return response(200,{ok:true});
    });
  } catch(e) {
    return e instanceof Response ? e : response(503,{error:'auth_unavailable'});
  }
}
