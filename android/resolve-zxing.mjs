// Resolve the exact decoder tested with our camera and album paths. No APK
// ever needs to download a component, contact Play Services or upload a frame.
import {createHash} from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const jar='core-3.5.3.jar';
const digest='8d8064c1636fdaef7189dd9055c7d59950a8940a12f2293956446ec3c109fd82';
const file=process.env.ZXING_CORE_JAR
  ?path.resolve(process.env.ZXING_CORE_JAR)
  :fileURLToPath(new URL('../build/deps/'+jar,import.meta.url));
function check(bytes){
  if(createHash('sha256').update(bytes).digest('hex')!==digest)
    throw Error('ZXing Core 3.5.3 文件校验失败，已停止构建');
}
if(process.env.ZXING_CORE_JAR||fs.existsSync(file)){
  check(fs.readFileSync(file));
}else{
  const url='https://repo.maven.apache.org/maven2/com/google/zxing/core/3.5.3/'+jar;
  const res=await fetch(url,{redirect:'error',signal:AbortSignal.timeout(60000)});
  if(!res.ok)throw Error('下载扫码依赖失败，可设置 ZXING_CORE_JAR 指向本地 ZXing Core 3.5.3');
  const bytes=Buffer.from(await res.arrayBuffer());
  check(bytes);
  fs.mkdirSync(path.dirname(file),{recursive:true});
  const tmp=file+'.'+process.pid+'.tmp';
  fs.writeFileSync(tmp,bytes,{flag:'wx'});
  fs.renameSync(tmp,file);
}
console.log(file);
