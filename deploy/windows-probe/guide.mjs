import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {marked} from 'marked';
const raw=(await readFile(new URL('./GUIDE.md',import.meta.url),'utf8')).replace(/\r/g,'');
const [intro,...parts]=raw.split(/^## /m);
const contents=parts.map(s=>{
  const [heading,...rest]=s.split('\n');
  return {heading:heading.replace(/^\d+　/,''),content:marked.parse(rest.join('\n'))};
});
const main=contents.map(({heading,content},i)=>
  '<section id="s'+i+'"><h2><span>'+String(i+1).padStart(2,'0')+'</span>'+heading+'</h2>'+content+'</section>').join('\n');
const menu=contents.map(({heading},i)=>'<a href="#s'+i+'">'+(i+1)+'　'+heading+'</a>').join('');
const body=`<!DOCTYPE html><html lang="zh-CN">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="referrer" content="no-referrer"><title>TripBook · Windows 与樱花配置教程</title>
<style>
*{box-sizing:border-box}body{background:#f4f6f1;color:#193737;font:16px/1.85 system-ui,"Microsoft YaHei","PingFang SC",sans-serif;margin:0}
main{max-width:1060px;margin:auto;padding:30px 22px 55px}
header{border-radius:23px;color:#f7faf4;padding:32px;background:#114b45;position:relative;overflow:hidden}
header:after{content:"";position:absolute;border:1px dashed #a1cabf;border-radius:50%;right:-52px;top:-130px;width:235px;height:235px;box-shadow:inset 0 0 0 40px #114b45,inset 0 0 0 200px #ffcb8d}
header>div{font-family:Georgia,serif;font-size:24px;font-weight:bold}
header small{font:500 13px system-ui;margin-left:12px;color:#b7dfcc}
h1{font-size:clamp(24px,4vw,34px);line-height:1.35;margin:19px 0 8px;position:relative;z-index:1}
header p{color:#e0f4e7;margin:0 0 6px;max-width:800px;font-size:15px}
.tiles{margin:18px 0 22px;display:grid;grid-template-columns:repeat(3,1fr);gap:10px}
.tiles>div{font-size:13px;padding:14px 20px;background:white;border-radius:16px;color:#4a6361}.tiles b{display:block;color:#15584d;font-size:19px}
article{display:grid;grid-template-columns:230px minmax(0,1fr);align-items:start;gap:20px}
nav{position:sticky;top:22px;font-size:14px}nav b{padding:8px 10px;display:block}
a{color:#006251;text-underline-offset:4px}
nav a{display:block;color:#325752;text-decoration:none;padding:7px 10px;border-radius:9px;line-height:1.6}
nav a:hover{background:#dfebe3}section{background:#fff;border:1px solid #e0e9e2;margin-bottom:18px;border-radius:18px;padding:24px 27px;scroll-margin-top:15px;overflow-wrap:anywhere}
h2{font-size:21px;line-height:1.4;margin:0 0 15px}h2 span{color:#0d7163;margin-right:11px;font-size:17px;font-variant-numeric:tabular-nums}
p{margin:9px 0}strong{color:#075e50}header strong{color:#ffdfa8}
ol,ul{padding-left:1.45em;margin:7px 0}li{padding:0 0 7px 3px}li::marker{font-weight:bold;color:#1b7766}
code{background:#edf3ed;color:#14554a;border-radius:5px;font-size:.92em;word-break:break-word;padding:2px 4px}
table{border-collapse:collapse;width:100%;font-size:15px;line-height:1.65;margin:16px 0}
th{text-align:left;background:#e2efe8;color:#214c43}
td,th{vertical-align:top;padding:10px 12px;border-bottom:1px solid #dfe7dd}td:first-child{width:30%;font-weight:600}
footer{text-align:center;font-size:14px}
@media(max-width:780px){main{padding:14px 12px 38px}header,section{padding:19px 16px}header:after{width:102px;height:102px;top:-55px;right:-40px;box-shadow:inset 0 0 0 14px #114b45,inset 0 0 0 100px #ffcb8d}header small{font-size:12px;display:block;margin:2px 0}
article{display:block}nav{position:static;padding:0 0 14px;columns:2;column-gap:8px}nav b{display:none}nav a{break-inside:avoid;font-size:13px;padding:6px 2px}
.tiles{grid-template-columns:1fr;gap:5px;margin:12px 0}.tiles>div{display:flex;flex-wrap:wrap;align-items:center;gap:8px;padding:8px 14px}.tiles b{font-size:15px}
h2{font-size:19px}table{font-size:14px}td,th{padding:8px 6px}body{font-size:15px}}
@media print{main,section{padding:0}section{border:0;margin:16px 0}body{font-size:11pt;background:#fff;line-height:1.45}article{display:block}nav,footer,.tiles,header:after{display:none}h2{break-after:avoid}li,tr{break-inside:avoid}header,header *{background:white!important;color:#132e28!important;padding:0}}
</style></head>
<body><main id="top"><header><div>TripBook<small>V3.6.2 PRE.1　/　WINDOWS x64</small></div><h1>用樱花连接两部手机</h1>${marked.parse(intro.replace(/^# .*$/m,''))}</header>
<div class="tiles"><div><b>127.0.0.1:3000</b>Windows 本地地址</div><div><b>TCP ＋ 自动 HTTPS</b>只占用一条隧道</div><div><b>2 部手机 × 2 种网络</b>无须填写旅行账号</div></div>
<article><nav><b>操作步骤</b>${menu}</nav><div>${main}</div></article>
<footer><a href="#top">返回顶部</a>　·　TripBook 3.6.2 试运行指南</footer></main></body></html>`;
const build=new URL('../../build/',import.meta.url);
await mkdir(build,{recursive:true});
await writeFile(new URL('TripBook-Guide.html',build),body);
