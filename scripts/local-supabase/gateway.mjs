// The path router a hosted project has in front of its services: /auth/v1 -> Auth, /rest/v1 -> REST, /storage/v1 -> Storage. Local use only.
import http from 'node:http';
const ROUTES = [['/auth/v1', 9999], ['/rest/v1', 54330], ['/storage/v1', 5000]];
const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*, authorization, apikey, content-type, prefer, x-client-info, x-supabase-api-version, content-profile, accept-profile, range, x-upsert, cache-control', 'access-control-allow-methods': 'GET,POST,PUT,PATCH,DELETE,HEAD,OPTIONS', 'access-control-expose-headers': '*' };
http.createServer((req, res) => {
  if (req.method === 'OPTIONS') { res.writeHead(204, CORS); return res.end(); }
  const r = ROUTES.find(([p]) => req.url.startsWith(p));
  if (!r) { res.writeHead(404, CORS); return res.end(); }
  const up = http.request({ host: '127.0.0.1', port: r[1], method: req.method, path: req.url.slice(r[0].length) || '/', headers: { ...req.headers, host: `127.0.0.1:${r[1]}` } }, (u) => {
    const h = { ...u.headers }; for (const k of Object.keys(h)) if (k.startsWith('access-control')) delete h[k];
    res.writeHead(u.statusCode, { ...h, ...CORS }); u.pipe(res);
  });
  up.on('error', () => { res.writeHead(502, CORS); res.end(); });
  req.pipe(up);
}).listen(54321, '127.0.0.1');
