const {start}=require('./browser.cjs');
const assert=require('node:assert/strict');
(async()=>{
 const {p,browser,c,errors}=await start(360,'chrome','about:blank');
 try{
 await c.addInitScript(data=>{
   let record={id:'nanao',title:'汕头 · 南澳岛',kind:'nanao',origin:'深圳北',destination:'汕头',start:'2027-01-01',people:2,budget:1800,data};
   window.saves=[];
   window.Native={
    read:k=>JSON.stringify(record),write:(k,v)=>{record=JSON.parse(v);return true;},
    exportFile:(name,mime,data)=>window.saves.push([name,mime,data.length,data.startsWith('\uFEFF'),data.includes('元旦用餐 QA'),data.includes('IslandHost')])
   };
 },require('./island-saved.json').data);
 await p.goto('http://127.0.0.1:5219/nanao.html?id=nanao&tab=budget');
 await p.click('#exportCsv');
 await p.click('#openBackup');await p.click('#saveBackup');await p.click('#saveHtml');
 await p.waitForFunction(()=>window.saves.length===3);
 const results=await p.evaluate(()=>window.saves);console.log(results);
 assert(results.every(([a,b,c,d,e,f])=>e&&!f));
 assert(results.find(([a,b])=>b==='text/csv')[3]);
 assert.equal(errors.length,0);
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
