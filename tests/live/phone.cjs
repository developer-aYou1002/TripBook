// One process per simulated phone. Use production trip normalization, persistence
// calls and merge logic. Only the display and Android SQLite bridge are stand-ins.
const {readFileSync:read}=require('node:fs');
const {createInterface}=require('node:readline');
const src=name=>read('src/'+name+'.js','utf8');
const built=read(process.env.TRIPBOOK_LIVE_HTML,'utf8').match(/<script id="program">([\s\S]*?)<\/script>/)[1];
const boundary=built.indexOf(src('storage'));
if(boundary<0||!built.includes(src('sync')))throw Error('Missing production sync code');
const host=`
const disk=new Map();
const N={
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
const methods=Function('crypto',prologue+'\n'+host+'\n'+src('storage')+'\n'+src('core')+
  '\nconst {check,normalize}=T;\n'+src('library')+'\n'+src('sync')+`
return {
  ...window.tripSync,
  init(kind) {
    const seed=kind==='custom'?T.parseImport(JSON.stringify(sample)):T.island();
    seed.cover='data:image/jpeg;base64,QUJD';
    put(seed);
    return seed.id;
  },
  edit(id,field,value) {
    const t=normalize(allTrips.get(id));
    if(field==='title')t.title=value;
    else if(field==='bill') {
      if(t.kind==='custom')t.plans[0].entries.push({id:value,title:'午餐',amount:21.33,category:'food',payer:0});
      else{
        if(!t.data)t.data=JSON.parse(window.tripSync.snapshot(id)).data;
        t.data.B.entries.push({id:value,item:'extra-food',amount:2133,day:'01-01',payer:'me',memo:'午餐'});
      }
    } else throw Error('unknown edit');
    put(normalize(t));
    return 'ok';
  },
  detail(id) {
    const x=allTrips.get(id);
    const wire=JSON.parse(window.tripSync.snapshot(id));
    const entries=(wire.kind==='custom'?wire.plans[0]:wire.data.B).entries;
    return JSON.stringify({title:x.title,cover:x.cover,entries,other:[...allTrips.values()].filter(t=>t.id!==id).map(t=>t.title)});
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
