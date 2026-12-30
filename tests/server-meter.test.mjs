import {test} from 'node:test';
import assert from 'node:assert/strict';
import {calendar,validLimits,counters,allowed,report,defaults} from '../deploy/windows-server/meter.mjs';
import {createRelay} from '../deploy/windows-server/deepseek.mjs';

test('quota periods use China time even on overseas hosts, validate whole integers and exact keys',()=>{
  assert.deepEqual(calendar(Date.parse('2027-01-31T15:59:59Z')),{day:'2027-01-31',month:'2027-01'});
  assert.deepEqual(calendar(Date.parse('2027-01-31T16:00:00Z')),{day:'2027-02-01',month:'2027-02'});
  assert.ok(validLimits(defaults,true));
  for(const patch of [{threshold:0},{threshold:101},{weather:-1},{amap:1.5},{lbs:'5000'},{daily:1}])
    assert.equal(validLimits({...defaults,...patch},true),false);
  assert.ok(validLimits({deepseek:0,amap:1000000}));
  for(const v of [null,{},[],{deepseek:1},{amap:1,deepseek:false},{deepseek:1,amap:1000001},{amap:0,deepseek:0,threshold:80}])
    assert.equal(validLimits(v),false);
});
test('month and daily counters remain distinct across accounts and grouped quota pools',async()=>{
  const fake={query:async(sql,args)=>{
    assert.deepEqual(args,['2027-01-31','2027-01-01']);
    return {rows:[{account:'a',weather:'8',deepseek:'10',places:1,lbs:2,today_deepseek:4,today_amap:2,tokens:56},
      {account:'b',weather:1,deepseek:1,places:3,lbs:2,today_deepseek:1,today_amap:6,tokens:9}]};
  }};
  const totals=await counters(fake,{day:'2027-01-31',month:'2027-01'});
  assert.equal(totals.all.amap,17);
  assert.equal(totals.all.tokens,65);
  assert.equal(totals.get('c').todayAmap,0);
  const state={limits:{...defaults,weather:10,monthlyDeepseek:11,amap:9},perUser:{a:{amap:2,deepseek:5}}};
  assert.equal(allowed(totals,state,'a','places'),false);
  assert.equal(allowed(totals,state,'b','places'),true);
  assert.equal(allowed(totals,state,'b','deepseek'),false);
  assert.equal(allowed(totals,state,'b','unknown'),false);
  const user=report(totals,state,'a');
  assert.equal(user.warnings.length,2);
  assert.match(user.warnings.join(' '),/4\/5/);
  assert.doesNotMatch(user.warnings.join(' '),/11\/11/);
  assert.equal(report(totals,state).warnings.length,3);
  state.limits.weather=9;
  assert.equal(allowed(totals,state,'b','weather'),false);
  assert.equal(allowed(totals,state,'b','lbs'),true);
  state.limits.amap=8;
  assert.equal(allowed(totals,state,'b','lbs'),false);
  state.limits.monthlyDeepseek=0;
  assert.equal(allowed(totals,state,'a','deepseek'),true);
});
test('charge one upstream call, account SSE usage once, refuse invalid / exhausted requests before network',async()=>{
  let calls=0,charged=0,used=0;
  const relay=createRelay({fetchImpl:async()=>{
    calls++;
    const frame=JSON.stringify({choices:[{delta:{content:'ok'},finish_reason:'stop'}],usage:{total_tokens:147}});
    return new Response('data: '+frame+'\n\ndata: [DONE]\n\n',{headers:{'Content-Type':'text/event-stream'}});
  }});
  const body={model:'deepseek-flash',stream:true,max_tokens:1024,messages:[{role:'user',content:'hello'}]};
  const opts={body,key:'demo-fake-credential',account:'a',valid:()=>true,charge:async k=>{
    assert.equal(k,'deepseek');return ++charged<2;
  },recordTokens:n=>{used+=n}};
  assert.equal((await relay({...opts,body:{}})).status,400);
  assert.equal(charged,0);
  assert.match(await (await relay(opts)).text(),/\[DONE\]/);
  assert.equal(used,147);
  const refused=await relay(opts);
  assert.equal(refused.status,429);
  assert.equal((await refused.json()).error,'quota_exceeded');
  assert.equal(calls,1);
});
