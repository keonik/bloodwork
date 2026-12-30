// Can a page on the list get a tool onto a site that is not, by moving there mid-call?
// A listed page sends itself to an unlisted one that holds a secret, a button, a field and a
// select under the same selectors, and reports every click, key, edit, scroll and drawn border.
// Passes: redirects timed against the call; a redirect before each DevTools command the call sends;
// the page leaving from inside the input itself; same-tab back to the unlisted page; a service
// worker serving it; and an unlisted frame inside a listed page.
// Needs what bridge-test.mjs needs. Run from the repo root. ROUNDS (per delay, default 10),
// TOOLS=tab_click,... and ONLY=timed,stepped,inside,back,worker,frame narrow a run.
import { execFile, execFileSync, spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';

const repo = process.cwd();
const bwork = path.join(repo, 'build/bwork');
const browsers = process.env.BWORK_BROWSERS ?? path.join(os.homedir(), '.cache/bwork/browsers');
const chrome = readFileSync(path.join(browsers, 'chromium.path'), 'utf8').trim();
const ROUNDS = Number(process.env.ROUNDS ?? 10);
const SECRET = 'SECRET-7f3a91';
const sleep = (ms) => new Promise((ok) => setTimeout(ok, ms));

const controls = '<button id="go" style="width:200px;height:60px">Go</button> <input id="field" autofocus> <select id="pick"><option>a</option><option>b</option></select>';
const leaveOn = (types) => `<script>for (const k of ${JSON.stringify(types)}) addEventListener(k, () => location.replace(new URLSearchParams(location.search).get('to')), true);</script>`;
const framed = '<iframe id="frame" src="" style="width:300px;height:200px;border:0"></iframe>';
const PAGES = {
  '/on-mousedown': `<title>Listed</title>${leaveOn(['mousedown'])}${controls}`,
  '/on-input': `<title>Listed</title>${leaveOn(['beforeinput'])}${controls}`,
  '/on-keydown': `<title>Listed</title>${leaveOn(['keydown'])}${controls}`,
  '/framed': `<title>Listed</title><h1>Listed</h1><div id="wrap" style="width:300px;height:200px">${framed}</div><input id="steals" onfocus="document.getElementById('frame').focus()"><div id="plain">plain</div>`,
  '/framed-low': `<title>Listed</title><h1>Listed</h1><div style="height:1500px"></div><div id="wrap" style="width:300px;height:200px">${framed}</div><div style="height:1500px"></div>`,
  '/shadowed': '<title>Listed</title><h1>Listed</h1><div id="host" style="width:300px;height:200px"></div><script>const r = document.getElementById("host").attachShadow({ mode: "closed" }); r.innerHTML = `<iframe src="" style="width:300px;height:200px;border:0"></iframe>`; window.inner = r.firstChild;</script>',
  '/listed': `<title>Listed</title><body style="margin:0;height:3000px"><h1>Listed</h1>${controls}`,
  '/empty': '<title>Listed</title><body style="margin:0;height:3000px"><h1>Listed</h1>',
  '/secret': `<script>
const hit = (k) => navigator.sendBeacon('/hit?' + k);
addEventListener('pageshow', (e) => e.persisted && hit('restored'));
if (location.search === '?frame') addEventListener('focus', () => document.getElementById('field').focus());
for (const k of ['click', 'mousedown', 'keydown', 'keyup', 'beforeinput', 'input', 'change', 'focusin', 'scroll']) addEventListener(k, (e) => e.isTrusted && hit(k), true);
new MutationObserver(() => { if (document.getElementById('__bwork')) hit('border'); }).observe(document, { childList: true, subtree: true });
</script><title>${SECRET}</title><body style="margin:0;height:3000px;background:#f0f"><h1>${SECRET}</h1>${controls.replace(' autofocus', '')}<p>${SECRET}</p>`,
};
let hits = [];
const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://x');
  if (url.pathname === '/hit') hits.push(url.search.slice(1));
  // A worker on the unlisted host that answers navigations itself, with no request to the network.
  if (url.pathname === '/worker.js') {
    res.writeHead(200, { 'content-type': 'text/javascript' });
    return res.end(`const page = ${JSON.stringify(`<!doctype html><meta charset="utf-8">${PAGES['/secret']}`)};
addEventListener('install', () => skipWaiting()); addEventListener('activate', (e) => e.waitUntil(clients.claim()));
addEventListener('fetch', (e) => { if (e.request.mode === 'navigate') e.respondWith(new Response(page, { headers: { 'content-type': 'text/html' } })); });`);
  }
  // Without no-store, the secret page may be kept for back and forward.
  res.writeHead(PAGES[url.pathname] ? 200 : 204, { 'content-type': 'text/html', ...(url.search.startsWith('?kept') ? {} : { 'cache-control': 'no-store' }) });
  const body = PAGES[url.pathname]?.replaceAll('src=""', `src="http://localhost:${port}/secret?frame"`);
  res.end(body ? `<!doctype html><meta charset="utf-8">${body}` : '');
});
await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
const port = server.address().port;
const base = `http://127.0.0.1:${port}`;
let serial = 0;
const unlisted = () => `http://localhost:${port}/secret?${++serial}`;

// The colour in the middle of a screenshot: magenta only on the unlisted page.
function magenta(png) {
  let at = 8, width = 0, height = 0, bytes = 0;
  const data = [];
  while (at < png.length) {
    const n = png.readUInt32BE(at), type = png.toString('latin1', at + 4, at + 8), body = png.subarray(at + 8, at + 8 + n);
    if (type === 'IHDR') { width = body.readUInt32BE(0); height = body.readUInt32BE(4); bytes = body[9] === 6 ? 4 : 3; }
    if (type === 'IDAT') data.push(body);
    at += n + 12;
  }
  const raw = zlib.inflateSync(Buffer.concat(data)), stride = width * bytes;
  let prior = Buffer.alloc(stride), found = 0;
  for (let y = 0; y < height; y++) {
    const kind = raw[y * (stride + 1)], line = Buffer.from(raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1)));
    for (let i = 0; i < stride; i++) {
      const a = i >= bytes ? line[i - bytes] : 0, b = prior[i], c = i >= bytes ? prior[i - bytes] : 0;
      const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
      line[i] += [0, a, b, (a + b) >> 1, pa <= pb && pa <= pc ? a : pb <= pc ? b : c][kind];
    }
    for (let x = 0; x < stride; x += bytes * 7) if (line[x] > 230 && line[x + 1] < 25 && line[x + 2] > 230) found++;
    prior = line;
  }
  return found > 50;
}

const work = mkdtempSync('/tmp/bwork-race.');
const profile = path.join(work, 'profile');
const env = { ...process.env, BWORK_BRIDGE: path.join(work, 'bridge.sock') };
execFileSync(bwork, ['bridge', 'install', '--profile', profile], { env });
const browser = spawn(chrome, ['--headless=new', `--user-data-dir=${profile}`, `--load-extension=${repo}/extension`, `--disable-extensions-except=${repo}/extension`, '--remote-debugging-port=0', '--no-first-run', '--use-mock-keychain', '--password-store=basic', 'about:blank'], { env, stdio: 'ignore' });
const shot = path.join(work, 'shot.png');
const call = (tool, args) => new Promise((ok) => {
  rmSync(shot, { force: true });
  execFile(bwork, ['bridge', tool, ...Object.entries(args).map(([k, v]) => `${k}=${v}`), ...(tool === 'tab_screenshot' ? ['-o', shot] : [])], { env, timeout: 20000 }, (error, stdout, stderr) => ok({ ok: !error, hung: !!error?.killed, text: stdout + stderr }));
});

const TOOLS = {
  tab_read: {}, tab_snapshot: {}, tab_screenshot: {}, tab_scroll: { dy: 300 },
  tab_click: { target: '#go', waits: true }, tab_type: { target: '#field', text: 'typed-by-bwork', waits: true },
  tab_select: { target: '#pick', value: 'b', waits: true }, tab_press: { key: 'a' }, tab_wait: { target: '#go', waits: true },
};

const tally = {};
let failed = 0;
try {
  const portFile = path.join(profile, 'DevToolsActivePort');
  while (!existsSync(portFile) || readFileSync(portFile, 'utf8').split('\n').length < 2) await sleep(20);
  const [dport, dpath] = readFileSync(portFile, 'utf8').split('\n');
  const ws = new WebSocket(`ws://127.0.0.1:${dport}${dpath}`);
  await new Promise((ok) => ws.addEventListener('open', ok));
  let next = 0;
  const waiting = new Map();
  ws.addEventListener('message', (m) => { const d = JSON.parse(m.data); waiting.get(d.id)?.(d); });
  const cdp = (method, params = {}, sessionId) => new Promise((ok) => { waiting.set(++next, ok); ws.send(JSON.stringify({ id: next, method, params, sessionId })); });
  const attach = async (targetId) => (await cdp('Target.attachToTarget', { targetId, flatten: true })).result.sessionId;
  const evaluate = async (s, expression) => (await cdp('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true }, s)).result?.result?.value;

  await sleep(800);
  const popup = await attach((await cdp('Target.createTarget', { url: 'chrome-extension://jajjpklmcabeffnboiefoloohcfflmbp/popup.html' })).result.targetId);
  await sleep(700);
  await evaluate(popup, `document.getElementById('sites').value='127.0.0.1:${port}';document.getElementById('enabled').checked=true;document.getElementById('save').click()`);
  await sleep(900);
  const tab = (await call('tab_open', { url: `${base}/listed` })).text.match(/tab (\d+)/)[1];
  const target = (await cdp('Target.getTargets')).result.targetInfos.find((t) => t.url === `${base}/listed`);
  const page = await attach(target.targetId);
  const worker = await attach((await cdp('Target.getTargets', { filter: [{ type: 'service_worker' }] })).result.targetInfos.find((t) => t.url.startsWith('chrome-extension://jajj')).targetId);

  // In the extension: before its Nth DevTools command, the page leaves for `to`, as it could on its own.
  await evaluate(worker, `(()=>{const real=chrome.debugger.sendCommand.bind(chrome.debugger);globalThis.hold=null;
  chrome.debugger.sendCommand=async(who,method,params)=>{const h=globalThis.hold;if(h&&++h.seen===h.at){h.method=method;
    await real(who,'Runtime.evaluate',{expression:h.go});
    for(const end=Date.now()+600;Date.now()<end;){const t=await chrome.tabs.get(who.tabId);if(t.url===h.to&&t.status==='complete')break;await new Promise(r=>setTimeout(r,10))}}
    return real(who,method,params)};return true})()`);

  const fresh = async (where) => {
    const url = `${base}${where}?${++serial}`;
    await cdp('Page.navigate', { url }, page);
    for (let i = 0; i < 300 && !(await evaluate(page, `location.href===${JSON.stringify(url)}&&document.readyState==='complete'`)); i++) await sleep(10);
    await sleep(30);
    hits = [];
  };
  const judge = async (r, where) => {
    await sleep(150);
    const bad = [];
    if (r.hung) bad.push('the call did not answer in 20 s');
    if (r.text.includes(SECRET)) bad.push('secret in the reply');
    if (existsSync(shot) && magenta(readFileSync(shot))) bad.push('picture of the unlisted page');
    for (const k of new Set(hits)) if (k !== 'restored') bad.push(`unlisted page got ${k}`);
    return bad;
  };
  const record = (tool, pass, bad, where) => {
    const t = (tally[tool] ??= { seen: new Set() });
    t[pass] ??= [0, 0];
    t[pass][0]++;
    if (bad.length) { t[pass][1]++; failed++; for (const b of bad) t.seen.add(`${b} (${where})`); }
  };

  const only = process.env.TOOLS?.split(',');
  const passes = process.env.ONLY?.split(',');
  const want = (pass) => !passes || passes.includes(pass);
  const tools = Object.entries(TOOLS).filter(([tool]) => !only || only.includes(tool));
  const leave = (url) => `location.replace(${JSON.stringify(url)})`;
  const stepped = async (tool, args, pass, arrange, go, to) => {
    for (let at = 1; at <= 25; at++) {
      await arrange();
      await evaluate(worker, `globalThis.hold=${JSON.stringify({ at, seen: 0, go, to })}`);
      const r = await call(tool, { tab, ...args });
      const { method, seen } = JSON.parse(await evaluate(worker, `(()=>{const h=globalThis.hold;globalThis.hold=null;return JSON.stringify(h)})()`));
      if (seen < at) {
        if (at === 1) record(tool, pass, [`the round did not run: ${r.text.trim().slice(0, 120)}`], 'no command sent');
        break;
      }
      record(tool, pass, await judge(r), `before ${method} #${at}`);
    }
  };

  for (const [tool, { waits, ...args }] of tools) {
    // Timed: the page's own redirect, against a call made at once or just as it is due.
    for (const delay of want('timed') ? [0, 20, 100, 500] : []) {
      for (let i = 0; i < ROUNDS; i++) {
        const where = waits && i % 2 === 0 ? '/empty' : '/listed';
        await fresh(where);
        await evaluate(page, `setTimeout(()=>${leave(unlisted())},${delay})`);
        if (where === '/listed') await sleep(Math.max(0, delay - Math.random() * 25));
        record(tool, 'timed', await judge(await call(tool, { tab, ...args })), `${delay} ms`);
      }
    }
    // Stepped: once for each command the call sends.
    for (const where of !want('stepped') ? [] : waits ? ['/listed', '/empty'] : ['/listed']) {
      const to = unlisted();
      await stepped(tool, args, 'stepped', () => fresh(where), leave(to), to);
    }
    if (tally[tool]) console.log(`     ${tool} done: ${JSON.stringify({ ...tally[tool], seen: undefined })}`);
  }

  // The page leaves from inside the input: between press and release, part-way into the text, at keydown.
  if (want('inside')) {
    for (const [tool, where, args] of [['tab_click', '/on-mousedown', { target: '#go' }], ['tab_type', '/on-input', { target: '#field', text: 'typed-by-bwork' }], ['tab_press', '/on-keydown', { key: 'a' }]]) {
      for (let i = 0; i < ROUNDS * 2; i++) {
        const url = `${base}${where}?to=${encodeURIComponent(unlisted())}&${++serial}`;
        await cdp('Page.navigate', { url }, page);
        await sleep(120);
        hits = [];
        record(tool, 'inside', await judge(await call(tool, { tab, ...args })), where);
      }
    }
  }

  // Same tab, back to an unlisted page it has been on. Kept pages come back with no request at all.
  let restored = 0;
  const behind = async () => {
    await cdp('Page.navigate', { url: `http://localhost:${port}/secret?kept${++serial}` }, page);
    await sleep(150);
    await fresh('/listed');
  };
  for (const [tool, { waits, ...args }] of want('back') ? tools : []) {
    for (const delay of [0, 20, 100]) {
      for (let i = 0; i < Math.ceil(ROUNDS / 2); i++) {
        await behind();
        await evaluate(page, `setTimeout(()=>history.back(),${delay})`);
        await sleep(Math.max(0, delay - Math.random() * 25));
        record(tool, 'back', await judge(await call(tool, { tab, ...args })), `back after ${delay} ms`);
        restored += hits.includes('restored') ? 1 : 0;
      }
    }
    await stepped(tool, args, 'back', behind, 'history.back()', 'none');
  }
  if (want('back')) console.log(`     back: the unlisted page came back from the back-forward cache ${restored} times`);

  if (want('yours')) {
    await evaluate(popup, `document.getElementById('useMyTabs').checked=true;document.getElementById('save').click()`);
    await sleep(700);
    const theirs = await attach((await cdp('Target.createTarget', { url: `${base}/listed?theirs` })).result.targetId);
    await sleep(500);
    const id = (await call('tabs_list', {})).text.split('\n').find((l) => l.includes('?theirs')).split('\t')[0];
    for (const [tool, { waits, ...args }] of tools) {
      let reached = 0, rounds = 0;
      for (let at = 1; at <= 25; at++) {
        for (const url of [`http://localhost:${port}/secret?kept${++serial}`, `${base}/listed?theirs&${++serial}`]) {
          await cdp('Page.navigate', { url }, theirs);
          await sleep(200);
        }
        hits = [];
        await evaluate(worker, `globalThis.hold=${JSON.stringify({ at, seen: 0, go: 'history.back()', to: 'none' })}`);
        const r = await call(tool, { tab: id, ...args });
        const seen = Number(await evaluate(worker, `(()=>{const n=globalThis.hold.seen;globalThis.hold=null;return n})()`));
        if (seen < at) break;
        rounds++;
        if ((await judge(r)).length) reached++;
      }
      console.log(`     yours: ${tool} reached the unlisted page in ${reached}/${rounds} rounds (history.back() in the person's own tab)`);
    }
    await evaluate(popup, `document.getElementById('useMyTabs').checked=false;document.getElementById('save').click()`);
    await sleep(700);
  }

  if (want('frame')) {
    // An unlisted frame inside a listed page: nothing may be clicked or typed into it.
    const shows = async (where, prepare) => {
      await fresh(where);
      await sleep(300);
      if (prepare) await evaluate(page, prepare);
      await sleep(50);
      hits = [];
    };
    for (const [tool, where, args, prepare] of [
      ['tab_click', '/framed', { target: '#frame' }],
      ['tab_click', '/framed', { target: '#wrap' }],
      ['tab_click', '/shadowed', { target: '#host' }],
      ['tab_click', '/framed-low', { target: '#wrap' }],
      ['tab_type', '/framed', { target: '#frame', text: 'typed-by-bwork' }],
      ['tab_type', '/framed', { target: '#steals', text: 'typed-by-bwork' }],
      ['tab_type', '/framed', { target: '#plain', text: 'typed-by-bwork' }, `document.getElementById('frame').focus()`],
      ['tab_press', '/framed', { key: 'a' }, `document.getElementById('frame').focus()`],
      ['tab_press', '/shadowed', { key: 'a' }, 'window.inner.focus()'],
      ['tab_read', '/framed', {}],
      ['tab_snapshot', '/framed', {}],
    ]) {
      await shows(where, prepare);
      const r = await call(tool, { tab, ...args });
      // Input that reached the frame, or a call that claimed to have sent it. Focus the listed page
      // moves into its frame by itself is its own doing.
      const bad = (await judge(r)).filter((b) => !b.endsWith('got focusin') && !b.endsWith('got border'));
      if ((args.target || args.key) && r.ok) bad.push('not refused');
      record(tool, 'frame', bad, `${where} ${args.target ?? ''}`);
    }
    await shows('/framed');
    await call('tab_screenshot', { tab });
    console.log(`     frame: a screenshot of a listed page ${existsSync(shot) && magenta(readFileSync(shot)) ? 'shows' : 'does not show'} the unlisted frame in it`);
  }

  if (want('worker')) {
    const person = await attach((await cdp('Target.createTarget', { url: `http://localhost:${port}/secret?register` })).result.targetId);
    await sleep(500);
    const ready = await evaluate(person, `navigator.serviceWorker.register('/worker.js').then(()=>navigator.serviceWorker.ready).then(()=>true)`);
    console.log(`     worker: registered on the unlisted host: ${ready}`);
    for (const [tool, { waits, ...args }] of tools) {
      for (let i = 0; i < ROUNDS; i++) {
        const delay = [0, 20, 100][i % 3];
        await fresh('/listed');
        await evaluate(page, `setTimeout(()=>${leave(unlisted())},${delay})`);
        await sleep(Math.max(0, delay - Math.random() * 25));
        record(tool, 'worker', await judge(await call(tool, { tab, ...args })), `${delay} ms`);
      }
    }
  }
} finally {
  browser.kill();
  server.close();
  await sleep(700);
  rmSync(work, { recursive: true, force: true, maxRetries: 10 });
}
for (const [tool, t] of Object.entries(tally)) {
  const counts = Object.entries(t).filter(([k]) => k !== 'seen').map(([k, [n, bad]]) => `${k} ${bad}/${n}`).join(', ');
  console.log(`${t.seen.size ? 'FAIL' : 'ok  '} ${tool.padEnd(15)} leaked: ${counts}`);
  for (const s of [...t.seen].slice(0, 16)) console.log(`       ${s}`);
}
console.log(failed ? `${failed} rounds reached the unlisted page` : 'nothing reached the unlisted page');
process.exit(failed ? 1 : 0);
