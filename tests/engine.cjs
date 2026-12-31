// node tests/engine.cjs — local deterministic DeepSeek fixtures only.
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');
const read=f=>fs.readFileSync(path.join(__dirname,'..',f),'utf8');
const {T,E}=Function('crypto',read('src/core.js')+'\n'+read('src/ai-engine.js')+'\nreturn {T,E:PlannerEngine}')(require('node:crypto').webcrypto);
const encode=JSON.stringify,copy=v=>JSON.parse(encode(v));
const example=JSON.parse(read('docs/导入示例-周末漫游.json'));
let cases=0;
function test(label,fn){
  fn();cases++;console.log('OK',label);
}
test('custom trips open on the local day within the active plan, otherwise day one',()=>{
 const t={start:'2026-12-31',active:0,plans:[T.emptyPlan(3),T.emptyPlan(1)]};
 const at=(day,hour)=>new Date(2027,0,day,hour,30);
 assert.equal(T.todayIndex(t,at(-1,23)),0);
 assert.equal(T.todayIndex(t,at(0,23)),0);
 assert.equal(T.todayIndex(t,at(1,0)),1);
 assert.equal(T.todayIndex(t,at(2,23)),2);
 assert.equal(T.todayIndex(t,at(3,0)),0);
 t.active=1;
 assert.equal(T.todayIndex(t,at(1,0)),0);
});
test('locked multi-plan ledgers stay independent, including the zero index and duplicate names',()=>{
 const plans=[12.3,0.01,20].map((amount,i)=>({...T.emptyPlan(1,'路线'),entries:[{id:'cost'+i,title:'打车',category:'bus',amount}]}));
 const old=T.normalize({title:'周末',start:'2027-01-01',plans,active:1});
 assert.equal(T.planView(old).locked,false);
 const locked=T.selectPlan(old,'0',true);
 assert.equal(locked.active,0);
 assert.equal(T.stats(locked).actual,1230);
 const choices=T.planView(locked);
 assert.equal(new Set(choices.planChoices.map(p=>p.title)).size,3);
 assert.match(choices.other,/2 笔 .*20\.01/);
 assert.throws(()=>T.selectPlan(locked,'2'),/解锁/);
 assert.throws(()=>T.selectPlan(locked,'7',true),/变化/);
 const imported=T.parseImport(encode(T.envelope({...locked,active:1})));
 assert.equal(imported.active,0);
 assert.equal(imported.lockedPlan,0);
 const next=T.selectPlan(imported,'1',true);
 assert.equal(T.stats(next).actual,1);
 assert.equal(next.lockedPlan,1);
 const unlocked=T.selectPlan(next,'1',false);
 assert.equal(unlocked.active,1);
 assert.equal(T.planView(unlocked).locked,false);
 assert.deepEqual(T.selectPlan(unlocked,'2').plans,old.plans);
 assert.equal(T.normalize({...locked,lockedPlan:88}).lockedPlan,undefined);
 assert.equal(T.normalize({...locked,plans:[locked.plans[0]]}).lockedPlan,undefined);
});
const sampleRequest={
 origin:'深圳北',destination:'汕头',start:'2027-01-01',dayCount:2,people:3,budget:2200,planCount:2,
 preferences:['少换乘','少走路'],station:'汕头站',departure:'19:00',buffer:90,
 fixed:[{day:1,time:'08:00',duration:0,title:'退房',estimate:0},{day:0,time:'08:30',duration:100,title:'去程',category:'rail',estimate:320.50}]
};
test('request generated from allow-listed metadata, chronology fixed and caller unchanged',()=>{
 const r={...copy(sampleRequest),apiKey:'PRIVATE',cover:'PRIVATE',names:['PRIVATE'],entries:['PRIVATE']};
 const before=encode(r);r.fixed[0].passenger='PRIVATE';
 const task=E.generate(r),q=JSON.parse(task.user);
 assert.equal(q.fixed[0].title,'去程');assert.equal(q.target,'17:30');
 assert.equal(q.fixed[1].estimate,0);
 assert.doesNotMatch(task.user,/PRIVATE/);
 assert.equal(encode(r.fixed[1]),encode(JSON.parse(before).fixed[1]));
 assert.equal(r.fixed[0].title,'退房');
 assert.match(task.system,/json/);assert(task.maxTokens>=4096);
});
test('fixed metadata, accounts and locks cannot be overwritten by response',()=>{
 const crafted=copy(example),r=copy(sampleRequest);
 Object.assign(crafted.trip,{id:'spoof',start:'1999-01-01',active:1,people:4,archived:true,budget:1,cover:'http://x'});
 const p=crafted.trip.plans[0];
 p.checks[0].done=true;
 p.entries=[{title:'实付',amount:10}];
 Object.assign(p.days[0].items[0],{fixed:0,id:'spoof',photo:'PRIVATE',done:true,closed:true,estimate:900,duration:1,title:'错误',category:'food'});
 p.days[1].items.unshift({fixed:1,estimate:88});
 const task=E.generate(r); r.people=15; r.fixed[1].estimate=8;
 const {trip:t,verify,summaries}=task.parse('```json\n'+encode(crafted)+'\n```');
 assert.equal(t.origin,'深圳北');assert.equal(t.active,0);assert.notEqual(t.id,'spoof');assert.equal(t.archived,false);
 assert.equal(t.budget,2200);assert.equal(t.start,'2027-01-01');assert.equal(t.people,3);
 assert.equal(t.names[0],'旅客1');assert.equal(t.cover,'');assert.equal(summaries.length,2);
 assert(verify.some(x=>x.includes('固定时间')));
 for(const np of t.plans){
  assert.equal(np.entries.length,0);assert(!np.checks.some(h=>h.done));
  assert.equal(np.departure,'19:00');assert.equal(np.station,'汕头站');assert.equal(np.buffer,90);
  const a=np.days[0].items[0];
  assert.equal(a.title,'去程');assert.equal(a.lock,'08:30');assert.equal(a.duration,100);assert.equal(a.estimate,320.50);assert.equal(a.category,'rail');
  assert.notEqual(a.id,'spoof');assert.equal(a.photo,'');assert(!a.closed&&!a.done);
  const b=np.days[1].items[0];
  assert.equal(b.title,'退房');assert.equal(b.lock,'08:00');assert.equal(b.duration,0);assert.equal(b.estimate,0);
  assert.equal(np.days.flatMap(d=>d.items).filter(a=>a.lock).length,2);
 }
 assert.deepEqual(T.parseImport(encode(T.envelope(t))),t);
});
test('compact response converts options and warns about return/price',()=>{
 const task=E.generate({...sampleRequest,dayCount:1,fixed:[],planCount:1,budget:10});
 const r=task.parse(encode({title:'旅程',plans:[{title:'走走',summary:'打车少走路',checks:['确认班次'],days:[{start:'17:00',items:[
 {title:'下午茶',category:'餐饮',duration:20,estimate:20},
 {title:'返回汕头站',category:'bus',options:[['公交',45,12],['打车',20,45]],selected:1}
 ]}]}],verify:['核实路况']}));
 const p=r.trip.plans[0],s=T.analyze(p);
 assert.equal(r.summaries[0],'打车少走路');assert.equal(s.forecast,6500);assert.equal(s.spare,-10);
 assert(r.verify.some(v=>v.includes('超出预算')));assert(r.verify.some(v=>v.includes('晚 10 分钟')));
 assert(r.verify.includes('核实路况'));assert.equal(p.days[0].items[0].category,'food');
});
test('bad date, impossible schedules, oversized jobs, corrupt replies and dangerous keys fail closed',()=>{
 for(const patch of [{dayCount:0},{dayCount:12,planCount:3},{start:'2027-02-29'},{departure:'00:20',buffer:30},
  {fixed:[{day:1,time:'18:00',duration:30}]},{fixed:[{day:0,time:'10:00',duration:70},{day:0,time:'10:30',duration:5}]}]){
   assert.throws(()=>E.generate({...sampleRequest,...patch}));
 }
 const task=E.generate(sampleRequest);
 for(const raw of ['','  ','{"plans": []}','{"plans":[','{"constructor":{}}','null','[]','{"plans":[{},{}]}','{"plans":[{}]}']){
  assert.throws(()=>task.parse(raw));
 }
 assert.throws(()=>task.parse(encode({...example,trip:{...example.trip,plans:[example.trip.plans[0]]}})));
 const wrong=copy(example);wrong.trip.plans[0].days[0].items.push({fixed:1});
 assert.throws(()=>task.parse(encode(wrong)));
});
function base(){
 const t=T.parseImport(encode(example)),p=t.plans[0],d=p.days[0];
 t.names=['PRIVATE姓名','另外一个'];t.title='PRIVATE标题';t.cover='data:image/jpeg;base64,QUJD';
 d.items[0].title='PRIVATE锁定';
 d.items[1].note='PRIVATE备注';
 d.items[2].done=true;d.items[2].title='PRIVATE完成';
 d.items[3].closed=true;d.items[3].title='PRIVATE结清';
 d.items[4].photo='data:image/jpeg;base64,QUJD';d.items[4].title='PRIVATE有照片';
 d.items[5].title='PRIVATE已付款';
 p.entries=[{id:'PRIVATE',amount:1234.51,item:d.items[5].id,day:0,title:'PRIVATE账目',category:'food',memo:'PRIVATE备注',payer:1}];
 p.days[1].items[0].title='PRIVATE其他日期';
 t.plans[1].title='PRIVATE其他方案';
 d.items.push({id:'not-chosen',title:'PRIVATE未选',duration:5});
 return T.normalize(t);
}
const update=(id,fields)=>({op:'update',itemId:id,fields});
const proposal=(...changes)=>encode({changes,reason:'减少换乘'});
test('generated trips and revisions condition live information on current matching sources',()=>{
 const t=base();
 const tasks=[E.generate(sampleRequest),E.revise(t,0,'按天气调整行程',['sun-to-town'])];
 for(const task of tasks){
   assert.doesNotMatch(task.system,/没有实时数据|仅在本轮已启用高德/);
   assert.match(task.system,/本轮系统明确标注网页来源/);
   assert.match(task.system,/地点和日期相符/);
   assert.match(task.system,/超出预报期不推测天气/);
   assert.match(task.system,/禁止声称已核实/);
 }
});
test('only selected editable rows transmitted, with temporary IDs and no local notes/accounts',()=>{
 const t=base();
 assert.deepEqual(E.editable(t,0),['sun-to-town','not-chosen']);
 const task=E.revise(t,0,'改打车',['sun-to-town']),input=JSON.parse(task.user);
 assert.doesNotMatch(task.user,/PRIVATE|sun-to-town|data:image|not-chosen|1234\.51|sun-stay|18:30/);
 assert.deepEqual(input.items.filter(x=>x.editable).map(x=>x.id),['s1']);
 assert.deepEqual(Object.keys(input.items[0]),['id','editable','start','duration']);
 assert.equal(input.items[1].title,'车站到老街');
 assert.throws(()=>E.revise(t,0,'随意',['sun-train','sun-stay']));
 assert.throws(()=>E.revise(t,0,'',E.editable(t,0)));
 assert.throws(()=>E.revise(T.island(),0,'更改',[]));
 assert.equal(JSON.parse(E.revise(t,1,'打车',E.editable(t,1)).user).target,'17:00');
});
test('updates change effective times/costs while preserving paid amounts, photos, notes and other days',()=>{
 const t=base(),before=encode(t),task=E.revise(t,0,'尽量少走路',['sun-to-town']);
 const r=task.parse(proposal(update('s1',{selected:1})));
 assert.equal(r.reason,'减少换乘');assert.equal(encode(t),before);
 const pr=r.trip.plans[0],a=pr.days[0].items[1];
 assert.equal(T.duration(a),20);assert.equal(T.cost(a),3800);
 assert.equal(a.note,'PRIVATE备注');
 assert.deepEqual(pr.entries,t.plans[0].entries);
 assert.deepEqual(pr.days[1],t.plans[0].days[1]);assert.deepEqual(r.trip.plans[1],t.plans[1]);
 assert.deepEqual(pr.days[0].items.filter((_,i)=>i!==1),t.plans[0].days[0].items.filter((_,i)=>i!==1));
 const c=task.parse(proposal(update('s1',{duration:610,estimate:12.34})));
 assert.equal(T.cost(c.trip.plans[0].days[0].items[1]),1234);
 assert.equal(T.duration(c.trip.plans[0].days[0].items[1]),610);
 assert(c.verify.some(v=>v.includes('锁定时间')));
});
test('add/move/remove preserve relative order and data of every protected entry',()=>{
 const t=base(),p=t.plans[0],task=E.revise(t,0,'加休息，把交通后移',E.editable(t,0));
 const ops=[{op:'move',itemId:'s1',afterId:'s2'},{op:'add',afterId:null,item:{title:'出发准备',duration:5}},{op:'remove',itemId:'s7'}];
 const d=task.parse(proposal(...ops)).trip.plans[0].days[0];
 assert.equal(d.items[0].title,'出发准备');assert.equal(d.items[3].id,'sun-to-town');
 assert.deepEqual(d.items.filter(a=>a.id!=='sun-to-town').slice(1),p.days[0].items.filter(a=>!E.editable(t,0).includes(a.id)));
});
test('forbidden changes, stale revisions, fabricated IDs and unknown operations fail atomically',()=>{
 const t=base(),before=encode(t),task=E.revise(t,0,'调整',['sun-to-town']);
 for(const id of ['s0','s2','s3','s4','s5','s6','s7','sun-to-town','s999','__proto__']){
  for(const op of [update(id,{duration:1}),{op:'remove',itemId:id},{op:'move',itemId:id,afterId:null}]){
   assert.throws(()=>task.parse(proposal(update('s1',{title:'错误的部分应用'}),op)));
  }
 }
 for(const bad of [update('s1',{selected:9}),update('s1',{duration:-1}),update('s1',{estimate:-100}),update('s1',{lock:'13:00'}),update('s1',{closed:true}),
 {op:'clear'}, {op:'remove',itemId:'s1',dayIndex:1},{op:'move',itemId:'s1',afterId:'s1'},{op:'add',afterId:null,item:{title:'x',duration:120,photo:'bad'}}]){
  assert.throws(()=>task.parse(proposal(bad)));
 }
 for(const other of [{planIndex:1},{dayIndex:1},{baseRevision:'fake'},{entries:[]},{trip:{}}]){
  assert.throws(()=>task.parse(encode({...other,changes:[update('s1',{duration:5})]})));
 }
 assert.equal(encode(t),before);
 t.modified++;
 assert.throws(()=>task.parse(proposal(update('s1',{selected:1}))),/已更新/);
});
test('a confirmed last-mile transfer cannot disappear to create a false arrival margin',()=>{
 const t=base(),task=E.revise(t,1,'顺路换乘',E.editable(t,1));
 for(const op of [{op:'remove',itemId:'s5'},update('s5',{duration:0}),update('s5',{title:'海边闲逛'}),{op:'add',item:{title:'饭后闲逛',duration:100},afterId:'s5'}]){
   assert.throws(()=>task.parse(proposal(op)),/到站交通/);
 }
 assert.equal(T.analyze(task.parse(proposal(update('s5',{selected:1}))).trip.plans[0]).spare,60);
 assert(task.parse(proposal(update('s5',{duration:120}))).verify.some(s=>s.includes('到站目标晚')));
});
console.log('Passed',cases,'engine groups');

