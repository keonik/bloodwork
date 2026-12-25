import http from 'node:http';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), 'site');
const types = { '.html': 'text/html', '.csv': 'text/csv', '.js': 'text/javascript' };
// Server-rendered pages, for tests that run without JavaScript.
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const page = (title, body) => `<!doctype html><meta charset="utf-8"><title>${title}</title>${body}`;
const catalog = [['Ash kettle', 24], ['Red lantern', 18], ['Iron spade', 31], ['Red ledger', 9], ['Oak stool', 46]];
const loginForm = (note) => page('Log in', `<h1>Log in</h1><p id="note">${note}</p><form method="post" action="/login"><input type="hidden" name="next" value="/account"><label>User <input id="user" name="user" required></label><label>Password <input id="pass" name="pass" type="password" required></label><label><input id="remember" type="checkbox" name="remember"> Remember me</label><button>Log in</button></form>`);
const read = (req) => new Promise((ok) => { let b = ''; req.on('data', (d) => (b += d)); req.on('end', () => ok(new URLSearchParams(b))); });
async function dynamic(req, res, url) {
  const send = (body, status = 200, headers = {}) => { res.writeHead(status, { 'content-type': 'text/html', 'cache-control': 'no-store', ...headers }); res.end(body); };
  const user = /(?:^|; )user=([^;]*)/.exec(req.headers.cookie ?? '')?.[1];
  if (url.pathname === '/login' && req.method === 'GET') return send(loginForm(''));
  if (url.pathname === '/login') {
    const f = await read(req);
    if (f.get('pass') !== 'hunter2') return send(loginForm('Wrong password'), 401);
    return send('', 303, { location: f.get('next'), 'set-cookie': `user=${encodeURIComponent(f.get('user'))}; Path=/; HttpOnly` });
  }
  if (url.pathname === '/account') {
    if (!user) return send('', 302, { location: '/login' });
    return send(page('Account', `<h1>Hello ${esc(decodeURIComponent(user))}</h1><p><a href="/search">Search the shop</a></p>`));
  }
  if (url.pathname === '/away') return send('', 302, { location: `http://localhost:${req.socket.localPort}/login` });
  if (url.pathname === '/search') {
    const q = url.searchParams.get('q') ?? '';
    const max = Number(url.searchParams.get('max') || Infinity);
    const hits = catalog.filter(([n, p]) => n.toLowerCase().includes(q.toLowerCase()) && p <= max);
    return send(page('Search', `<h1>Search</h1><form action="/search"><input id="q" name="q" value="${esc(q)}"><select id="max" name="max"><option value="">Any price</option><option value="20">Under 20</option><option value="40">Under 40</option></select><button>Search</button></form><p id="count">${hits.length} results</p><table><tr><th>Item</th><th>Price</th></tr>${hits.map(([n, p]) => `<tr><td>${n}</td><td>${p}</td></tr>`).join('')}</table>`));
  }
  return false;
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://local');
  if ((await dynamic(req, res, url)) !== false) return;
  const p = path.normalize(decodeURIComponent(req.url.split('?')[0]));
  try {
    const file = path.join(root, p === '/' ? 'index.html' : p);
    const body = await readFile(file);
    res.writeHead(200, { 'content-type': types[path.extname(file)] ?? 'application/octet-stream', 'cache-control': 'no-store' });
    res.end(body);
  } catch {
    res.writeHead(404).end('not found');
  }
});
server.listen(Number(process.argv[2] ?? 8765), '127.0.0.1', () => console.log(server.address().port));
