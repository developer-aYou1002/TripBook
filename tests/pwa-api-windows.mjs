// Run from the repository root after building the PWA or set TRIPBOOK_PACKAGE
// to the extracted Windows server folder. Set PGMB to a local PostgreSQL bin
// on other platforms. Only the two public providers are mocked. The loopback
// proxy simulates the tunnel headers and never forwards to an external site.
import assert from 'node:assert/strict';
import {request,createServer} from 'node:http';
import {mkdtemp,rm} from 'node:fs/promises';
import {once} from 'node:events';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {createTestPool} from '../neon/test-pool.ts';
import {issueInvite} from '../neon/registration.ts';
import {newKey,seal,snapshot} from '../deploy/windows-server/snapshot.mjs';
import {createRequire} from 'node:module';
import {pathToFileURL} from 'node:url';
const {webkit,chromium,devices}=createRequire(import.meta.url)(process.env.PLAYWRIGHT_MODULE||'playwright');
const {start}=await import(pathToFileURL(resolve(process.env.TRIPBOOK_PACKAGE||'.','deploy/windows-server/server.mjs')));
const pool=await createTestPool(), db=await pool.connect(),key=newKey();
const invite=(await issueInvite(db,null,1,1,true)).inviteCode;
const fixture=seal(await snapshot(db),key);db.release();await pool.end();
const origin='https://local-qa-example.nyat.app:45321',host=new URL(origin).host;
const root=await mkdtemp(join(tmpdir(),'priv-qa-'));
const mapKey='c'.repeat(32), DS=newKey();
let server,browser,proxy;
const calls=[];
try{
 server=await start({adminPort:0,publicPort:0,root,bin:process.env.PGMB,fetchImpl:async(url,init)=>{
  const u=new URL(url);
  if(u.hostname==='restapi.amap.com'){
   assert.equal(u.searchParams.get('key'),mapKey);
   assert.equal(u.pathname,'/v3/weather/weatherInfo');
   calls.push('weather');
   return Response.json({status:'1',...(u.searchParams.get('extensions')==='base'?
    {lives:[{city:'南澳县',temperature:'21',weather:'多云',reporttime:'2026-12-30 10:00'}]}:
    {forecasts:[{city:'南澳县',casts:[{date:'2026-12-31',dayweather:'晴',nightweather:'多云',daytemp:'23',nighttemp:'17'}]}]})});
  }
  assert.equal(u.hostname,'api.deepseek.com');assert.equal(init.headers.Authorization,'Bearer '+DS);
  const body=JSON.parse(init.body),ask=!body.messages.some(m=>m.role==='tool');
  if(ask)assert.ok(body.tools.some(t=>t.function.name==='amap_weather'));
  calls.push('deepseek');
  const delta=ask?{tool_calls:[{index:0,id:'tool1',type:'function',function:{name:'amap_weather',arguments:'{"city":"440523"}'}}]}:
      {content:'测试天气 · 南澳县明天白天晴，夜间多云。'};
  const reply={choices:[{delta,finish_reason:ask?'tool_calls':'stop'}],usage:{total_tokens:270}};
  return new Response('data: '+JSON.stringify(reply)+'\n\ndata: [DONE]\n\n',{headers:{'Content-Type':'text/event-stream'}});
 }});
 const admin=async(path,body)=>{
   const r=await fetch('http://127.0.0.1:'+server.adminPort+'/'+path,{method:body?'POST':'GET',headers:{Authorization:'Bearer '+server.key,'X-TripBook-Origin':origin,'X-TripBook-Unlock':key},body});
   assert.equal(r.status,200);return (await r.json()).ai;
 };
 let ai=await admin('install',fixture);
 for (const patch of [{key:DS},{mapKey}])ai=await admin('ai-key',JSON.stringify({revision:ai.revision,...patch}));
 proxy=createServer((req,res)=>{
  const headers={...req.headers,host,origin};
  const out=request({hostname:'127.0.0.1',port:server.status().publicPort,path:req.url,method:req.method,headers},r=>{res.writeHead(r.statusCode,r.headers);r.pipe(res)});
  out.on('error',()=>res.destroy());req.pipe(out);
 }).listen(0,'127.0.0.1');await once(proxy,'listening');
 const site='http://127.0.0.1:'+proxy.address().port+'/';
 const chrome=process.argv.includes('--chromium');
 browser=chrome?await chromium.launch({executablePath:process.env.CHROMIUM_EXECUTABLE}):await webkit.launch();
 const p=await browser.newPage({...devices['iPhone 13'],deviceScaleFactor:1,serviceWorkers:'block'});
 p.setDefaultTimeout(8000);
 await p.route('**/*',r=>r.request().url().startsWith(site)?r.continue():r.abort());
 p.on('dialog',d=>d.accept());const errors=[];p.on('pageerror',e=>errors.push(e.name));
 p.on('response',r=>{if(r.url().includes('/v1/ai/'))console.log('route',new URL(r.url()).pathname,r.status())});
 const sheet=p.locator('#tb-sync'),chat=p.locator('#tb-chat');
 const press=(name,root=sheet)=>root.getByRole('button',{name,exact:true}).click();
 const go=a=>p.locator('[data-a="'+a+'"]').first().click();
 await p.goto(site);await press('注册');
 const passwd=newKey().slice(0,22)+'1A';
 for(const [field,value] of [['用户名','云海旅人'],['密码',passwd],['确认密码',passwd],['注册邀请码',invite]])
   await sheet.getByLabel(field,{exact:true}).fill(value);
 await press('注册并登录');await press('我已保存，继续');
 await p.waitForFunction(()=>window.TripAI&&window.tripSync);
 await go('files');await go('webaipolicy');
 await sheet.getByText('用量概览').waitFor();
 await sheet.getByRole('button',{name:/管理 云海旅人/}).click();
 for(const name of ['高德','DeepSeek']){
  await sheet.getByLabel(name+' 来源').selectOption('shared');
  await sheet.getByLabel(name+' 日限').fill('2');
 }
 await press('保存更改');await press('确认保存');
 await sheet.getByText('用量概览').waitFor();await press('关闭');await go('webChat');
 await chat.locator('.tc-maps').filter({hasText:'已开启'}).waitFor();
 await chat.getByLabel('输入问题').fill('帮我查一下南澳县明天的天气和气温。');
 await press('发送',chat);
 await chat.getByText(/南澳县 · 多云/).waitFor();
 assert.deepEqual(calls,['deepseek','weather','weather','deepseek']);
 const {usage}=await admin('status');
 assert.equal(usage.weather,2);assert.equal(usage.deepseek,2);assert.equal(usage.tokens,540);
 await press('返回',chat);await go('files');await go('webaipolicy');
 await sheet.getByText('用量概览').waitFor();
 assert.match(await sheet.innerText(),/额度提醒|已达上限/);
 assert.deepEqual(errors,[]);
 console.log('PASS',chrome?'Chromium':'WebKit','Windows service + PostgreSQL, register, assign, chat, forecast, counters, warnings');
}finally{
 await browser?.close();proxy?.close();await server?.close();await rm(root,{recursive:true,force:true});
}
