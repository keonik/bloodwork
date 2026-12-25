import http from 'node:http';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), 'site');
const types = { '.html': 'text/html', '.csv': 'text/csv', '.js': 'text/javascript' };
const server = http.createServer(async (req, res) => {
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
