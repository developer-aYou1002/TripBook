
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
 let ctx=read(),r=ctx.days[0].find(x=>x.editable);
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

