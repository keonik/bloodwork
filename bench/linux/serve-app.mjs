// The built Angular app, with /api proxied to the backend, on one origin.
// usage: node serve-app.mjs DIST PORT API_PORT
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
const [dist, port, apiPort] = process.argv.slice(2);
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.jpeg': 'image/jpeg', '.jpg': 'image/jpeg', '.png': 'image/png', '.woff': 'font/woff', '.ttf': 'font/ttf' };
http.createServer(async (req, res) => {
  if (req.url.startsWith('/api/')) {
    const up = http.request({ host: '127.0.0.1', port: apiPort, path: req.url, method: req.method, headers: req.headers }, (r) => { res.writeHead(r.statusCode, r.headers); r.pipe(res); });
    up.on('error', () => res.writeHead(502).end());
    return req.pipe(up);
  }
  const p = path.normalize(decodeURIComponent(req.url.split('?')[0]));
  let file = path.join(dist, p);
  let body = await readFile(file).catch(() => null);
  if (body === null) { file = path.join(dist, 'index.html'); body = await readFile(file); }
  res.writeHead(200, { 'content-type': types[path.extname(file)] ?? 'application/octet-stream', 'cache-control': 'no-store' });
  res.end(body);
}).listen(Number(port), '127.0.0.1');
