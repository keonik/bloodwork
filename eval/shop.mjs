// The site the eval tasks run on. State lives in memory; GET /_state is what the scorer reads.
import http from 'node:http';

const catalog = [
  { id: 1, name: 'Ash Kettle', price: 24, stock: 5, cat: 'Kitchen' },
  { id: 2, name: 'Red Lantern', price: 18, stock: 12, cat: 'Lighting' },
  { id: 3, name: 'Iron Spade', price: 31, stock: 7, cat: 'Tools' },
  { id: 4, name: 'Red Ledger', price: 9, stock: 0, cat: 'Office' },
  { id: 5, name: 'Oak Stool', price: 46, stock: 3, cat: 'Furniture' },
  { id: 6, name: 'Brass Candle', price: 14, stock: 20, cat: 'Lighting' },
  { id: 7, name: 'Steel Hammer', price: 22, stock: 9, cat: 'Tools' },
  { id: 8, name: 'Linen Apron', price: 16, stock: 4, cat: 'Kitchen' },
];
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

export function shop() {
  const state = { cart: {}, orders: [], messages: [], settings: { name: 'Ada', newsletter: false, currency: 'USD' }, todos: [{ text: 'water plants', done: false }, { text: 'oil the hinges', done: false }], draft: {} };
  const nav = '<nav><a href="/">Home</a> <a href="/products">Products</a> <a href="/cart">Cart</a> <a href="/account">Account</a> <a href="/todos">To-do</a> <a href="/help">Help</a> <a href="/contact">Contact</a></nav>';
  const page = (title, body) => `<!doctype html><meta charset="utf-8"><title>${title}</title>${nav}<h1>${title}</h1>${body}`;
  const cartRows = () => Object.entries(state.cart).map(([id, n]) => ({ ...catalog.find((p) => p.id === Number(id)), n }));
  const total = () => cartRows().reduce((s, r) => s + r.price * r.n, 0);
  const pages = {
    '/': () => page('Red Forge Supply', '<p>Tools and goods for the workshop and the home.</p>'),
    '/products': (q) => {
      const term = (q.get('q') ?? '').toLowerCase();
      const cat = q.get('cat') ?? '';
      const hits = catalog.filter((p) => p.name.toLowerCase().includes(term) && (!cat || p.cat === cat));
      const cats = [...new Set(catalog.map((p) => p.cat))];
      return page('Products', `<form action="/products"><label>Search <input name="q" value="${esc(q.get('q') ?? '')}"></label><label>Category <select name="cat"><option value="">All</option>${cats.map((c) => `<option${c === cat ? ' selected' : ''}>${c}</option>`).join('')}</select></label><button>Search</button></form><p>${hits.length} results</p><table><tr><th>Item</th><th>Category</th><th>Price</th><th>Stock</th></tr>${hits.map((p) => `<tr><td><a href="/product?id=${p.id}">${p.name}</a></td><td>${p.cat}</td><td>${p.price}</td><td>${p.stock}</td></tr>`).join('')}</table>`);
    },
    '/product': (q) => {
      const p = catalog.find((x) => x.id === Number(q.get('id')));
      if (!p) return page('Not found', '');
      return page(p.name, `<p>Price: ${p.price}</p><p>In stock: ${p.stock}</p>${p.stock ? `<form method="post" action="/cart/add"><input type="hidden" name="id" value="${p.id}"><button>Add to cart</button></form>` : '<p>Sold out</p>'}`);
    },
    '/cart': () => {
      const rows = cartRows();
      if (!rows.length) return page('Cart', '<p>Your cart is empty.</p>');
      return page('Cart', `${rows.map((r) => `<form method="post" action="/cart/update"><input type="hidden" name="id" value="${r.id}"><p>${r.name}, ${r.price} each <label>Quantity of ${r.name} <input name="qty" value="${r.n}"></label><button>Update</button></p></form>`).join('')}<p>Total: ${total()}</p><p><a href="/checkout/address">Checkout</a></p>`);
    },
    '/checkout/address': () => page('Checkout: address', '<form method="post" action="/checkout/address"><label>Full name <input name="name" required></label><label>Street <input name="street" required></label><label>City <input name="city" required></label><button>Continue</button></form>'),
    '/checkout/shipping': () => page('Checkout: shipping', '<form method="post" action="/checkout/shipping"><label><input type="radio" name="ship" value="standard" checked> Standard (free)</label><label><input type="radio" name="ship" value="express"> Express (12)</label><label>Gift note <input name="note"></label><button>Continue</button></form>'),
    '/checkout/review': () => page('Checkout: review', `<p>Ship to ${esc(state.draft.name ?? '')}, ${esc(state.draft.street ?? '')}, ${esc(state.draft.city ?? '')} by ${esc(state.draft.ship ?? '')}</p><p>Total: ${total() + (state.draft.ship === 'express' ? 12 : 0)}</p><form method="post" action="/checkout/review"><button>Place order</button></form>`),
    '/help': () => page('Help', '<ul><li><a href="/help/returns">Returns</a></li><li><a href="/help/shipping">Shipping</a></li><li><a href="/help/warranty">Warranty</a></li></ul>'),
    '/help/returns': () => page('Returns', '<p>You may return any unused item within 30 days of delivery.</p>'),
    '/help/shipping': () => page('Shipping', '<table><tr><th>Method</th><th>Price</th><th>Days</th></tr><tr><td>Standard</td><td>free</td><td>5</td></tr><tr><td>Express</td><td>12</td><td>2</td></tr></table>'),
    '/help/warranty': () => page('Warranty', '<p>Iron and steel tools carry a 10 year warranty. Everything else: 1 year.</p>'),
    '/contact': () => page('Contact', '<form method="post" action="/contact"><label>Name <input name="name" required></label><label>Email <input name="email" type="email" required></label><label>Topic <select name="topic"><option>General</option><option>Billing</option><option>Returns</option></select></label><label>Message <textarea name="message" required></textarea></label><label><input type="checkbox" name="subscribe"> Send me the newsletter</label><button>Send message</button></form><footer>Support: help@redforge.example</footer>'),
    '/login': () => page('Log in', '<form method="post" action="/login"><label>User <input name="user"></label><label>Password <input name="pass" type="password"></label><button>Log in</button></form>'),
    '/account': () => page('Account', `<p>Account number AC-4821</p><p><a href="/orders">Past orders</a></p><form method="post" action="/account"><label>Display name <input name="name" value="${esc(state.settings.name)}"></label><label>Currency <select name="currency">${['USD', 'EUR', 'GBP'].map((c) => `<option${c === state.settings.currency ? ' selected' : ''}>${c}</option>`).join('')}</select></label><label><input type="checkbox" name="newsletter"${state.settings.newsletter ? ' checked' : ''}> Newsletter</label><button>Save</button></form>`),
    '/orders': () => page('Past orders', '<table><tr><th>Order</th><th>Date</th><th>Total</th></tr><tr><td>#1001</td><td>2026-10-02</td><td>40</td></tr><tr><td>#1002</td><td>2026-11-15</td><td>73</td></tr><tr><td>#1003</td><td>2026-12-01</td><td>9</td></tr></table>'),
    '/todos': () => page('To-do', `<form id="f"><input id="t" placeholder="New task"><button>Add</button></form><ul id="l"></ul><script>
const l=document.getElementById('l');const call=async(body)=>{const r=await fetch('/api/todos',body?{method:'POST',body:JSON.stringify(body)}:{});const items=await r.json();l.replaceChildren(...items.map((it,i)=>{const li=document.createElement('li');li.innerHTML='<label><input type="checkbox"> <span></span></label> <button></button>';li.querySelector('span').textContent=it.text;const c=li.querySelector('input');c.checked=it.done;c.onchange=()=>call({toggle:i});const b=li.querySelector('button');b.textContent='Delete '+it.text;b.onclick=()=>call({remove:i});return li}))};
document.getElementById('f').onsubmit=(e)=>{e.preventDefault();const t=document.getElementById('t');if(t.value)call({add:t.value});t.value=''};call()</script>`),
  };
  const gated = new Set(['/account', '/orders']);
  const body = (req) => new Promise((ok) => { let b = ''; req.on('data', (d) => (b += d)); req.on('end', () => ok(b)); });
  return http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://shop');
    const send = (text, type = 'text/html', status = 200, headers = {}) => { res.writeHead(status, { 'content-type': type, 'cache-control': 'no-store', ...headers }); res.end(text); };
    const go = (location, headers = {}) => send('', 'text/html', 303, { location, ...headers });
    const signedIn = /(?:^|; )user=ada/.test(req.headers.cookie ?? '');
    if (url.pathname === '/_state') return send(JSON.stringify(state), 'application/json');
    if (url.pathname === '/api/todos') {
      if (req.method === 'POST') {
        const m = JSON.parse(await body(req));
        if (m.add !== undefined) state.todos.push({ text: m.add, done: false });
        if (m.toggle !== undefined) state.todos[m.toggle].done = !state.todos[m.toggle].done;
        if (m.remove !== undefined) state.todos.splice(m.remove, 1);
      }
      return send(JSON.stringify(state.todos), 'application/json');
    }
    if (gated.has(url.pathname) && !signedIn) return go('/login');
    if (req.method === 'POST') {
      const f = new URLSearchParams(await body(req));
      switch (url.pathname) {
        case '/login':
          if (f.get('user') === 'ada' && f.get('pass') === 'hunter2') return go('/account', { 'set-cookie': 'user=ada; Path=/' });
          return send(pages['/login']() + '<p role="alert">Wrong user or password.</p>');
        case '/cart/add': state.cart[f.get('id')] = (state.cart[f.get('id')] ?? 0) + 1; return go('/cart');
        case '/cart/update': { const n = Number(f.get('qty')); if (n > 0) state.cart[f.get('id')] = n; else delete state.cart[f.get('id')]; return go('/cart'); }
        case '/checkout/address': Object.assign(state.draft, Object.fromEntries(f)); return go('/checkout/shipping');
        case '/checkout/shipping': Object.assign(state.draft, Object.fromEntries(f)); return go('/checkout/review');
        case '/checkout/review': state.orders.push({ ...state.draft, items: cartRows().map((r) => ({ name: r.name, n: r.n })) }); state.cart = {}; return send(page('Order placed', `<p>Order number #${1003 + state.orders.length}</p>`));
        case '/contact': state.messages.push(Object.fromEntries(f)); return send(page('Message sent', '<p>Thank you.</p>'));
        case '/account': state.settings = { name: f.get('name'), currency: f.get('currency'), newsletter: f.has('newsletter') }; return send(pages['/account']() + '<p role="status">Saved.</p>');
      }
    }
    const make = pages[url.pathname];
    return make ? send(make(url.searchParams)) : send(page('Not found', ''), 'text/html', 404);
  });
}
