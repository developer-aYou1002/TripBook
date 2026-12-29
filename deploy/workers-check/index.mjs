// Diagnostic surface only. Never pass through a caller-supplied URL, body or headers.
import { page } from './page.mjs';

const origin = 'https://br-spring-resonance-br6asvmx-tripbook.compute.c-6.ap-southeast-1.aws.neon.tech';
const probe = '{"probe":"connection"}';
const common = {
  'Cache-Control': 'no-store',
  'X-Content-Type-Options': 'nosniff',
  'X-Robots-Tag': 'noindex, nofollow, noarchive',
  'Referrer-Policy': 'no-referrer',
  'Cross-Origin-Resource-Policy': 'same-origin',
  'X-Frame-Options': 'DENY',
  'Permissions-Policy': 'geolocation=(), microphone=(), camera=()',
};

function json(status, value) {
  return Response.json(value, { status, headers: common });
}

async function isProbe(req) {
  if (!/^application\/json(?:;\s*charset=utf-8)?$/i.test(req.headers.get('content-type') || '')) return false;
  if (!req.body || req.headers.has('content-encoding')) return false;
  const reader = req.body.getReader();
  let offset = 0;
  try {
    for (;;) {
      const {value, done} = await reader.read();
      if (done) return offset === probe.length;
      if (offset + value.length > probe.length) return false;
      for (const byte of value) if (byte !== probe.charCodeAt(offset++)) return false;
    }
  } catch {
    return false;
  } finally {
    reader.cancel().catch(() => {});
  }
}

async function check(register, transport) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 12000);
  const headers = { Accept: 'application/json', 'Cache-Control': 'no-store' };
  if (register) headers['Content-Type'] = 'application/json';
  try {
    const res = await transport(origin + (register ? '/v1/auth/register' : '/v1/health'), {
      method: register ? 'POST' : 'GET', headers, redirect: 'manual',
      body: register ? probe : undefined, signal: controller.signal,
    });
    if (res.status !== 200) {
      res.body?.cancel().catch(() => {});
      return json(502, { error: 'upstream', status: res.status });
    }
    if (!/^application\/json\b/i.test(res.headers.get('content-type') || '')) {
      return json(502, { error: 'unexpected' });
    }
    const data = await res.json().catch(() => null);
    if (data?.service !== 'tripbook' || (register ? data.registration !== 'invite' : data.protocol !== 1)) {
      return json(502, { error: 'unexpected' });
    }
    return json(200, register ? { service:'tripbook', registration:'invite' } : { service:'tripbook', protocol:1 });
  } catch {
    return controller.signal.aborted ? json(504, { error:'timeout' }) : json(502, { error:'unreachable' });
  } finally {
    clearTimeout(timer);
  }
}

export async function handle(req, env, transport = fetch) {
  const url = new URL(req.url);
  if (req.method === 'GET' && url.pathname === '/') {
    const nonce = crypto.randomUUID().replaceAll('-', '');
    return new Response(page(nonce), { headers: {
      ...common, 'Content-Type': 'text/html; charset=utf-8',
      'Content-Security-Policy': "default-src 'none'; script-src 'nonce-" + nonce +
        "'; style-src 'nonce-" + nonce + "'; connect-src 'self'; img-src data:; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
    }});
  }
  if (url.search || req.headers.has('authorization') || req.headers.has('cookie') ||
      (req.headers.has('origin') && req.headers.get('origin') !== url.origin) ||
      req.headers.get('sec-fetch-site') === 'cross-site') {
    return json(400, { error:'diagnostic_only' });
  }
  const route = req.method + ' ' + url.pathname;
  if (route === 'GET /edge') return json(200, { service:'tripbook-check', version:'3.6.2' });
  const register = route === 'POST /v1/auth/register';
  if (!register && route !== 'GET /v1/health') return json(404, { error:'not_found' });
  if (register && !(await isProbe(req))) return json(400, { error:'diagnostic_only' });
  // One small shared bucket per location. No identifiers, client IPs or cookies as keys.
  const { success } = await env.PROBES.limit({key:'tripbook-check'});
  if (!success) return json(429, { error:'wait' });
  return check(register, transport);
}

export default { fetch(req, env) { return handle(req, env); } };
