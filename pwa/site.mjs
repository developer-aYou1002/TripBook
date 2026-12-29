// The production Function and the localhost preview use the same routing table.
// No file paths, query values, cookies or request headers enter this public map.
import appLinks from './assetlinks.json' with {type:'json'};
import { gunzipSync } from 'node:zlib';

export const types = Object.freeze({
  'index.html': 'text/html; charset=utf-8',
  'nanao.html': 'text/html; charset=utf-8',
  'sw.js': 'text/javascript; charset=utf-8',
  'manifest.webmanifest': 'application/manifest+json; charset=utf-8',
  'icon-180.png': 'image/png',
  'icon-192.png': 'image/png',
  'icon-512.png': 'image/png',
});

function acceptsGzip(header) {
  return (header || '').toLowerCase().split(',').some(item => {
    const [method, weight] = item.trim().split(/\s*;\s*/);
    return method === 'gzip' && (!weight || Number(weight.replace(/^q\s*=\s*/, '')) > 0);
  });
}

export function createSite(api, {build, assets}) {
  const files = new Map();
  for (const [name, type] of Object.entries(types)) {
    const {base64, gzip} = assets[name];
    files.set('/'+name, {type, gzip, bytes:Buffer.from(base64, 'base64')});
  }

  return {
    async fetch(request) {
      const {pathname} = new URL(request.url);
      if (pathname.startsWith('/v1/')) return api.fetch(request);
      // Public package and certificate fingerprint. Android looks this up at
      // the origin root even though only /join is claimed by our manifest.
      if(pathname==='/.well-known/assetlinks.json'){
        if(!['GET','HEAD'].includes(request.method))return new Response(null,{status:405,headers:{Allow:'GET, HEAD'}});
        return new Response(request.method==='HEAD'?null:JSON.stringify(appLinks),{headers:{
          'Content-Type':'application/json', 'Cache-Control':'public, max-age=3600',
          'X-Content-Type-Options':'nosniff', 'Referrer-Policy':'no-referrer'
        }});
      }
      const file = files.get(['/','/join','/join/'].includes(pathname) ? '/index.html' : pathname);
      if (!file) return new Response(null, {status:404, headers:{'Cache-Control':'no-store'}});
      if (request.method !== 'GET' && request.method !== 'HEAD') {
        return new Response(null, {status:405, headers:{Allow:'GET, HEAD','Cache-Control':'no-store'}});
      }
      const headers = new Headers({
        'Content-Type':file.type,
        'X-TripBook-Build':build,
        'Cache-Control':'no-cache',
        'X-Content-Type-Options':'nosniff',
        'Referrer-Policy':'no-referrer',
        'Cross-Origin-Resource-Policy':'same-origin',
        'X-Frame-Options':'DENY',
        'Content-Security-Policy':"frame-ancestors 'none'",
      });
      let data = file.bytes;
      if (file.gzip) {
        headers.set('Vary', 'Accept-Encoding');
        if (acceptsGzip(request.headers.get('accept-encoding'))) {
          headers.set('Content-Encoding','gzip');
        } else {
          data = gunzipSync(data);
        }
      }
      headers.set('Content-Length', String(data.length));
      return new Response(request.method === 'HEAD' ? null : data, {headers});
    }
  };
}
