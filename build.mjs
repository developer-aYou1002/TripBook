import fs from 'node:fs';
import {createHash} from 'node:crypto';
const read=f=>fs.readFileSync('src/'+f,'utf8');
const target=process.argv.includes('--web-source')?'build/web-source/':'android/assets/';
fs.mkdirSync(target,{recursive:true});
const write=(f,d)=>fs.writeFileSync(target+f,d);
const old=read('nanao-base.html');
const hash=s=>"'sha256-"+createHash('sha256').update(s).digest('base64')+"'";
const spec=JSON.parse(read('meta.json'));
const at=old.indexOf('  const check = ok =>',old.indexOf('id="code-travel"')),end=old.indexOf('  restore(validate,parse);',at);
if(at<0||end<0)throw Error('island schema missing');
const verify=old.match(/ function verify\(s,groups\)\{[\s\S]+?\n \}/)[0];
const legs={};
for(const k of ['day1-2','day2-1','island1-1','day2-2','island1-3','island1-west','island1-east','island2-south','day2-south','island2-east','day2-east','return-0','return-2'])legs[k]={bus:true,taxi:true,bike:!['day1-2','day2-1','island1-1','return-2'].includes(k)};
const validator="function validateIsland(data){const trip="+JSON.stringify(spec.trip)+",originals=new Map("+JSON.stringify(spec.metas)+"),legs="+JSON.stringify(legs)+",has=k=>Object.hasOwn(legs,k),transit={verify},dateName={'01-01':1,'01-02':2,pre:1},categories=['rail','room','food','bus','other']; const defaultOrder=g=>[...originals].filter(([,v])=>!v.optional&&(v.list||v.group)===g).map(([k])=>k);\n"+verify+'\n'+old.slice(at,end)+'return validate(data)}\n';
// Share the same validator and sync engine without leaking extra globals into the island editor.
const islandSync=';(()=>{\n'+validator+read('core.js')+'\n'+read('activity.js')+'\n'+read('sync.js')+'\n})();';
const pre=read('storage.js')+'\n'+read('island-pre.js'),post=[read('island-post.js'),read('bill-lookup.js'),read('deepseek.js'),read('island-ai.js'),read('island-screens.js'),read('island-return.js'),read('island-ledger.js'),read('island-checklist.js'),read('advanced-schedule.js'),read('island-forms.js'),read('native-panels.js'),read('mobile.js'),read('chat.js'),islandSync].join('\n');
// Keep the original executable code intact so exports retain their strict CSP hashes.
const viewer=old.replace('</head>', '<style id="islandLoading">body{visibility:hidden}</style><style>'+read('bill-lookup.css')+'</style></head>').replace('script-src ','script-src '+hash(pre)+' '+hash(post)+' ')
 .replace('<script id="code-portable">',()=>'<script>'+pre+'</script><script id="code-portable">')
 .replace(/<\/body><\/html>\s*$/,()=>'<script>'+post+'</script></body></html>');
write('nanao.html',viewer);
const pics=[0,1,2,3].map(i=>'data:image/jpeg;base64,'+fs.readFileSync('art/scenic-'+i+'.jpg').toString('base64'));
const sample=JSON.parse(fs.readFileSync('docs/导入示例-周末漫游.json','utf8'));
const code=['const sample='+JSON.stringify(sample)+';',validator,read('storage.js'),read('core.js'),read('activity.js'),read('ui.js'),read('editor.js'),read('bill-lookup.js'),read('ledger.js'),read('deepseek.js'),read('ai-engine.js'),read('ai-ui.js'),read('trip-screens.js'),read('library.js'),read('sync.js'),read('travel-forms.js'),read('native-panels.js'),read('mobile.js'),read('chat.js')].join('\n');
if(/<\/script/i.test(code))throw Error('unsafe inline script');
const page=read('shell.html').replace('/*STYLE*/',()=>read('style.css')+'\n'+read('bill-lookup.css')+'\n'+read('ai.css')).replace('/*CODE*/',()=>code).replace('/*PHOTOS*/',()=>JSON.stringify(pics));
const program=page.match(/<script id="program">([\s\S]*?)<\/script>/)[1];
write('index.html',page.replace("script-src 'unsafe-inline'", "script-src "+hash(program)));
