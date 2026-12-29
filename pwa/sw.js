// Install the entire, public and credential-free app shell atomically. Never
// intercept API calls, invitations, external requests, downloads or backups.
const VERSION='tripbook-shell-__VERSION__';
const files=['/index.html','/nanao.html','/manifest.webmanifest','/icon-180.png','/icon-192.png','/icon-512.png'];
self.addEventListener('install',event=>event.waitUntil((async()=>{
 const cache=await caches.open(VERSION);
 await Promise.all(files.map(async path=>{
   const res=await fetch(path,{cache:'reload',credentials:'omit',redirect:'error'});
   if(!res.ok||res.headers.get('X-TripBook-Build')!==VERSION.slice(15))throw Error('Mixed or incomplete build');
   await cache.put(path,res);
 }));
})()));
self.addEventListener('activate',event=>event.waitUntil((async()=>{
 await Promise.all((await caches.keys()).filter(k=>k.startsWith('tripbook-shell-')&&k!==VERSION).map(k=>caches.delete(k)));
 await self.clients.claim();
})()));
self.addEventListener('fetch',event=>{
 const request=event.request,url=new URL(request.url);
 if(request.method!=='GET'||url.origin!==location.origin)return;
 const path=['/','/join','/join/'].includes(url.pathname)?'/index.html':url.pathname;
 if(!files.includes(path))return;
 event.respondWith((async()=> (await (await caches.open(VERSION)).match(path))||fetch(request))());
});
