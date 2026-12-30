import fs from 'node:fs';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {fileURLToPath} from 'node:url';
process.chdir(fileURLToPath(new URL('../',import.meta.url)));
execFileSync(process.execPath,['build.mjs','--web-source']);
const dir='build/pwa/',read=p=>fs.readFileSync(p,'utf8');
fs.mkdirSync(dir,{recursive:true});
const minimal=process.argv.includes('--local-only');
const assets={};
function write(name,data){fs.writeFileSync(dir+name,data);assets[name]=data}
for(const name of ['icon-180.png','icon-192.png','icon-512.png','manifest.webmanifest'])write(name,fs.readFileSync('pwa/'+name));
// Use the same bundled photograph on both entry points, even offline.
const bay=fs.readFileSync('art/scenic-0.jpg').toString('base64');
const css=read('pwa/app.css')+read('pwa/pocket.css')+(minimal?'':read('pwa/sync.css')+read('pwa/ai-settings.css')+read('pwa/ai-chat.css')+read('pwa/ai-planner.css'))+
  ':root{--bay-photo:url("data:image/jpeg;base64,'+bay+'")}';

const patch=(s,a,b)=>{
 if(!s.includes(a))throw Error('Missing build target '+a.slice(0,56));return s.replace(a,()=>b);
};
const ai=minimal?'':read('pwa/ai-tools.js')+'\n'+patch(read('pwa/ai-client.js'),'/* ai-settings */',read('pwa/ai-settings.js'));
const session=minimal?"window.PWAStore=await openTripBookStore('tripbook-preview');renderLibrary();":
 'await '+patch(patch(patch(patch(read('pwa/sync.js').replace(';(async launch','(async launch'),'/* account-client */',read('pwa/account.js')),
  '/* gate */',read('pwa/gate.js')),'/* enter */','renderLibrary'),'/* ai-client */',ai);
const boot=patch(patch(read('pwa/boot.js'),'/* storage */',read('pwa/storage.js')),'/* launch */',session);
function appendScript(html,code){
 const at=html.lastIndexOf('</body>');
 if(at===-1)throw Error('Missing document body');
 return html.slice(0,at)+'<script>'+code+'</script>'+html.slice(at);
}
const hash=code=>"'sha256-"+createHash('sha256').update(code).digest('base64')+"'";
for(const name of ['index.html','nanao.html']){
 const sea=name==='nanao.html';
 let html=read('build/web-source/'+name);
 html=patch(html,'const fallback=()=>window.localStorage;', 'const fallback=()=>window.PWAStore||window.localStorage;');
 html=patch(html,'Object.keys(fallback())', '(window.PWAStore?.keys()||Object.keys(fallback()))');
 html=html.replaceAll('window.localStorage.getItem(pref)','(window.PWAStore||window.localStorage).getItem(pref)')
          .replaceAll('window.localStorage.setItem(pref','(window.PWAStore||window.localStorage).setItem(pref');
 if(!sea){
   html=patch(html,"seeded=localStorage.getItem('seeded')==='yes'","seeded=!window.PWAStore&&localStorage.getItem('seeded')==='yes'");
   if(!minimal){
     html=patch(html,"if(base&&AI.enabled())links.splice(1,0,['ai','spark','AI 规划']);",
       "if(AI.enabled()){if(base)links.splice(1,0,['ai','spark','AI 规划']);links.splice(2,0,['webChat','webChat','AI 助手'])}");
     html=patch(html,"if(page==='ai'){ui.innerHTML=AI.screen()","if(page==='ai'){ui.dataset.view=page;ui.innerHTML=AI.screen()");
     html=patch(html,"['files','folder','资料与备份']","['files','person','我的']");
     html=patch(html,'ui.innerHTML=screen[page]()+dock(links);','ui.dataset.view=page;ui.innerHTML=screen[page]()+dock(links);');
     html=patch(html,"imageField(t?.cover||'','选择封面照片'),","imageField(t?.cover||'','选择封面照片')+(!id&&window.TripSync?select('syncMode','保存方式',{cloud:'本机和云端 · 联网后自动同步',local:'仅保存在本机'},'cloud'):' '),");
     html=patch(html,"else if(!id){archive=false;goTrip(next.id)}","else if(!id){archive=false;goTrip(next.id);if(f.syncMode==='cloud')window.TripSync?.schedule(next.id)}");
   }
   html=patch(html,'document.documentElement.outerHTML.replace','(window.cleanWebTemplate||document.documentElement.outerHTML).replace');
   html=patch(html,"if(!keys.length&&!seeded)","if(!keys.length&&!seeded&&!window.PWAStore?.getItem('@seeded'))");
   html=patch(html,"try{localStorage.setItem('seeded','yes')}catch{}", "if(window.PWAStore&&!PWAStore.getItem('@seeded'))PWAStore.setItem('@seeded','yes');else if(!window.PWAStore)try{localStorage.setItem('seeded','yes')}catch{}");
   html=patch(html,"location.replace('nanao.html?id='+t.id+(idx===undefined?'':'&plan='+idx))","webVisit('nanao.html?id='+t.id+(idx===undefined?'':'&plan='+idx))");
   html=patch(html,"location.replace('nanao.html?id='+id+'&tab=budget')","webVisit('nanao.html?id='+id+'&tab=budget')");
   html=patch(html,"location.replace('nanao.html?id='+id+'&tab=export')","webVisit('nanao.html?id='+id+'&tab=export')");
   html=patch(html,"accept=\".json,.html,.zip,application/json,text/html,application/zip\"","accept=\".json,.html,application/json,text/html\"");
 }else{
   html=patch(html,"const exit=()=>location.replace('index.html')","const exit=()=>webVisit('index.html')");
   html=patch(html,'整库自动备份请在「我的」中设置。','整库导出请返回旅行库，进入「我的」。');
 }
 const scanner=sea||minimal?'':read('pwa/jsqr.js')+'\n'+read('pwa/scan.js')+'\n';
 const sharing=minimal?'':read('pwa/qr.js');
 const extra=scanner+sharing+'\n'+read('pwa/app.js')+(minimal?'':'\n'+read('pwa/ai-chat.js'));
 html=appendScript(html,extra);
 const hashes=[hash(boot)];
 html=html.replace(/<script( id="[^"]+")?>([\s\S]*?)<\/script>/g,(_,id,code)=>{
   hashes.push(hash(code));
   return '<script'+(id||'')+' type="application/x-tripbook">'+code+'</script>';
 });
 const policy="default-src 'none'; script-src "+hashes.join(' ')+"; style-src 'unsafe-inline'; img-src 'self' data: blob:; media-src 'self' blob:; object-src 'none'; base-uri 'none'; form-action 'none'; connect-src 'self'"+(minimal?'':' https://api.deepseek.com https://restapi.amap.com')+"; worker-src 'self'; frame-src 'none'; manifest-src 'self'";
 html=html.replace(/<meta http-equiv="Content-Security-Policy"[^>]*>/,'<meta http-equiv="Content-Security-Policy" content="'+policy+'">');
 html=html.replace(/<meta name="theme-color" content="[^"]+">/,'<meta name="theme-color" content="#f5f7f9">');
 html=patch(html,'</head>',`<meta name="referrer" content="no-referrer"><meta name="robots" content="noindex,nofollow">
 <link rel="manifest" href="/manifest.webmanifest"><link rel="apple-touch-icon" href="/icon-180.png">
 <meta name="apple-mobile-web-app-title" content="旅行手记"><meta name="apple-mobile-web-app-capable" content="yes">
 <style>${css}</style></head>`);
 html=patch(html,'<html lang="zh-CN">','<html lang="zh-CN" class="tb-locked">');
 html=html.replace(/<body[^>]*>/,m=>m+'<div id="launch-note">正在打开旅行手记…</div>');
 write(name,appendScript(html,boot));
}
const digest=createHash('sha256');
for(const data of Object.values(assets))digest.update(data);
const sw=read('pwa/sw.js'),build=digest.update(sw).digest('hex').slice(0,16);
write('sw.js',sw.replace('__VERSION__',build));
fs.writeFileSync('build/pwa-assets.json',JSON.stringify({build,files:Object.keys(assets)}));
console.log('TripBook Web',build,Object.keys(assets).length,'public files');
