// Feed the actual browser request through the Windows allow-list, decoder
// and response filter. The upstream is entirely synthetic and cannot dial out.
const {randomBytes}=require('node:crypto');
const assert=require('node:assert/strict');
module.exports=async function relayReply(route,upstream){
 const {createRelay}=await import('../deploy/windows-server/deepseek.mjs');
 const key=randomBytes(32).toString('hex');
 const relay=createRelay({fetchImpl:async(url,opts)=>{
   assert.equal(url,'https://api.deepseek.com/chat/completions');
   assert.ok(new Headers(opts.headers).get('authorization')==='Bearer '+key);
   assert.ok(!opts.body.includes(key));
   return upstream;
 }});
 const result=await relay({account:'test',key,body:route.request().postDataJSON(),valid:()=>true});
 assert.equal(result.status,200);
 const body=await result.text();
 assert.ok(!body.includes(key));
 return route.fulfill({body,contentType:result.headers.get('content-type')});
};
