// The local test site: a product list with a button, and an order form whose result carries a
// code the agent can only learn by submitting. `orders` records what the server received.
import http from 'node:http';
import { createHash } from 'node:crypto';

const page = (title, body) => `<!doctype html><meta charset="utf-8"><title>${title}</title>
<style>body{font:14px system-ui;margin:24px}td,th{padding:2px 8px;text-align:left}label{display:block;margin:8px 0}</style>
<h1>${title}</h1>${body}`;

const rows = Array.from({ length: 30 }, (_, i) => `<tr><td>Item ${i + 1}</td><td>${['Lamp', 'Desk', 'Chair', 'Shelf', 'Rug'][i % 5]}</td><td>${(7.5 + ((i * 13) % 41)).toFixed(2)}</td><td><a href="/item/${i + 1}">Details</a></td></tr>`).join('');

export const catalog = page('Catalog', `<nav><a href="/">Home</a> <a href="/order">Order</a></nav>
<p>Thirty products, listed below. Prices are in euros.</p>
<button id="count" type="button" onclick="document.getElementById('n').textContent=++window.n||(window.n=1)">Count</button> <span id="n">0</span>
<table><tr><th>Name</th><th>Kind</th><th>Price</th><th></th></tr>${rows}</table>`);

const form = page('Order', `<form method="post" action="/order">
<label>Name <input id="name" name="name" required></label>
<label>Email <input id="email" name="email" type="email" required></label>
<label>Plan <select id="plan" name="plan"><option>Basic</option><option>Pro</option><option>Team</option></select></label>
<button id="send">Place order</button></form>`);

export const orderCode = (name, email, plan) => 'ORD-' + createHash('sha256').update(`${name}|${email}|${plan}`).digest('hex').slice(0, 6).toUpperCase();

export async function serve() {
  const orders = [];
  const server = http.createServer((req, res) => {
    const send = (body) => { res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' }); res.end(body); };
    if (req.method === 'POST' && req.url === '/order') {
      let text = '';
      req.on('data', (d) => (text += d));
      req.on('end', () => {
        const order = Object.fromEntries(new URLSearchParams(text));
        orders.push(order);
        const code = orderCode(order.name, order.email, order.plan);
        send(page('Order placed', `<p id="done">Thank you. Your order code is <strong>${code}</strong>.</p>`));
      });
      return;
    }
    if (req.url === '/order') return send(form);
    if (req.url === '/') return send(catalog);
    res.writeHead(404);
    res.end();
  });
  await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
  return { url: `http://127.0.0.1:${server.address().port}`, port: server.address().port, orders, close: () => { server.closeAllConnections(); server.close(); } };
}
