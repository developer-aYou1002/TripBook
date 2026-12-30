// One process per simulated phone. Use production trip normalization, persistence
// calls and merge logic. Only the display and Android SQLite bridge are stand-ins.
const {readFileSync:read}=require('node:fs');
const {createInterface}=require('node:readline');
const src=name=>read('src/'+name+'.js','utf8');
const built=read(process.env.TRIPBOOK_LIVE_HTML,'utf8').match(/<script id="program">([\s\S]*?)<\/script>/)[1];
const boundary=built.indexOf(src('storage'));
if(boundary<0||!built.includes(src('sync'))||!built.includes(src('activity')))throw Error('Missing production sync code');
const host=`
const disk=new Map();
let author='';
const N={
  author:()=>author,
  keys:()=>JSON.stringify([...disk.keys()]), read:k=>disk.get(k),
  write:(k,v)=>{disk.set(k,v);return true},
  remove:k=>disk.delete(k)
};
const window={Native:N},document={documentElement:{outerHTML:''},querySelector:()=>null,addEventListener(){}};
const $=()=>({textContent:'',dataset:{}}),sheet={open:false,addEventListener(){}};
const actions={},page='home',drag=false,allTrips=new Map(),current=null;
function go(){} function render(){}
`;
const prologue=built.slice(0,boundary); // sample and generated island validator
const methods=Function('crypto',prologue+'\n'+host+'\n'+src('storage')+'\n'+src('core')+'\n'+src('activity')+
  '\nconst {check,normalize}=T;\n'+src('library')+'\n'+src('sync')+`
return {
  ...window.tripSync,
  author(name){author=name;return 'ok'},
  init(kind) {
    const seed=kind==='custom'?T.parseImport(JSON.stringify(sample)):T.island();
    seed.cover='data:image/jpeg;base64,QUJD';
    put(seed);
    return seed.id;
  },
  edit(id,field,value) {
    // The island editor writes a detached model via IslandHost. Its
    // validator alone does not clone the previous persisted data.
    const t=normalize(T.parse(JSON.stringify(allTrips.get(id))));
    const island=t.kind==='nanao';
    if(island&&!t.data)t.data=JSON.parse(window.tripSync.snapshot(id)).data;
    const p=island?t.data.B:t.plans[0];
    if(field==='title')t.title=value;
    else if(field==='time'){
      if(island)p.train=value;
      else p.days[0].start=value;
    }else if(field==='bill'){
      p.entries.push(island?{id:value,item:'extra-food',amount:2133,day:'01-01',payer:'me',memo:'午餐'}:
        {id:value,title:'午餐',amount:21.33,category:'food',payer:0});
    }else if(field==='deleteBill')p.entries=p.entries.filter(e=>e.id!==value);
    else throw Error('unknown edit');
    put(normalize(t),true);
    return 'ok';
  },
  detail(id) {
    const x=allTrips.get(id);
    const wire=JSON.parse(window.tripSync.snapshot(id));
    const {entries}=wire.kind==='custom'?wire.plans[0]:wire.data.B;
    const time=wire.kind==='custom'?wire.plans[0].days[0].start:wire.data.B.train;
    return JSON.stringify({title:x.title,cover:x.cover,entries,time,other:[...allTrips.values()].filter(t=>t.id!==id).map(t=>t.title)});
  }
};
`)(require('node:crypto').webcrypto);
createInterface({input:process.stdin}).on('line',line=>{
  try{
    const {method,args}=JSON.parse(line);
    console.log(JSON.stringify({result:methods[method](...args)}));
  }catch(e){
    console.log(JSON.stringify({error:e.message}));
  }
});
