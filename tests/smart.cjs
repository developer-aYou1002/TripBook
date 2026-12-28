
const {webkit}=require(process.env.PLAYWRIGHT_MODULE||'playwright'),fs=require('fs'),assert=require('node:assert/strict');
(async()=>{
const b=await webkit.launch();try{
const p=await b.newPage();p.on('pageerror',e=>console.error(e.message));
await p.addInitScript(()=>{
 const store=new Map([['tb_nanao',JSON.stringify({id:'nanao',title:'南澳岛',kind:'nanao',people:2,start:'2027-01-01',budget:1800})]]);
 window.Native={mobile:()=>{},notice:()=>{},read:id=>store.get(id),write:(id,v)=>{store.set(id,v);return true},keys:()=>JSON.stringify([...store.keys()]),remove:id=>store.delete(id),aiRequest:()=>{},aiHasKey:()=>false,folder:()=>'',backupFailed:()=>false,lastBackup:()=>''};
});
for(const file of ['index.html','nanao.html?id=nanao&plan=A','nanao.html?id=nanao&plan=B']){
 await p.goto('http://127.0.0.1:5219/'+file);
 console.log(file,await p.evaluate(()=>{
 const ok=(x)=>{if(!x||x.error)throw Error(JSON.stringify(x))};
 const read=()=>{let x=chatPort('read');ok(x);return x.context};
 const preview=x=>chatPort('preview',x),apply=()=>chatPort('apply');
 if(!read()){
 const item={title:'晚饭',category:'food',minutes:50,cost:98};
 ok(preview({type:'create',title:'上海',people:2,start:'2027-01-01',days:[{start:'09:00',items:[item,{...item,title:'散步'}]}]}));ok(apply());
 }
 let ctx=read();
 const base=JSON.stringify(ctx);
 const testEdit=v=>preview({type:'edit',day:1,changes:[],...v});
 const group=ctx.days[0];
 const start=group.find(v=>v.editable);
 const a=start.time.match(/(\d\d):(\d\d)/),mm=Number(a[1])*60+Number(a[2])+5;
 const at=[Math.floor(mm/60),mm%60].map(x=>('0'+x).slice(-2)).join(':');
 ok(testEdit({resume:{id:start.id,at}}));
 ok(testEdit({resume:{id:start.id,at:"00:00"}}).error);
 ok(testEdit({order:[start.id]}).error);
 if(ctx.type==='普通'){
   ok(testEdit({order:group.map(v=>v.id).reverse()}));
   const result=testEdit({_legs:[{minutes:31}],changes:[{route:1,id:start.id,add:{category:"bus",title:"到站交通",minutes:2,cost:12}}]});
   ok(result);ok(result.options.length===1);
   plan().departure="13:00";plan().buffer=90;read();
   ok(testEdit({buffer:60}).error);ok(testEdit({changes:[{id:start.id,minutes:190}]}).error);
   ok(testEdit({changes:[{id:group.at(-1).id,remove:true}]}).error);
   plan().departure='';plan().buffer=90;read();
 }else{
   ok(testEdit({buffer:60}).error);
   ok(testEdit({order:group.map(v=>v.id).reverse()}).error);
   ok(testEdit({day:2,resume:{id:ctx.days[1].find(v=>v.editable).id,at:'18:45'}}).error);
   ok(testEdit({changes:[{id:ctx.days[2][0].id,minutes:1}]}).error);
 }
 ok(JSON.stringify(read())===base);
 let r=ctx.days[0].find(x=>x.editable);
 if(!r)throw Error('no flexible rows');
 let x={type:'edit',day:1,changes:[{id:r.id,minutes:r.min-1}]};
 const snap=()=>JSON.stringify(typeof IslandHost==='undefined'?current:model);
 const before=snap();ok(preview(x));ok(snap()===before);ok(apply());ok(apply().error);ok(snap()!==before);
 ctx=read();ok(preview({type:'edit',day:1,changes:[{id:'bad',minutes:10}]}).error);
 let bill={type:'bill',category:'food',amount:128.55,title:'午饭',day:1,payer:1};
 const mid=snap();ok(preview(bill));ok(snap()===mid);ok(apply());ok(apply().error);
 const paid=read().paidByCategory.food;ok(paid===128.55);ok(preview(bill).detail.includes('同额'));
 if(typeof IslandHost==='undefined')current.modified++;else state().entries[0].amount++;
 ok(apply().error);
 return [ctx.name,ctx.plan,r.name,paid];
 }));
}
}finally{await b.close()}
})().catch(e=>{console.error(e);process.exit(1)})

