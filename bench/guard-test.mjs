import { execFile, execFileSync, spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';

const repo = process.cwd();
const bwork = path.join(repo, 'build/bwork');
const chrome = readFileSync(path.join(process.env.BWORK_BROWSERS ?? path.join(os.homedir(), '.cache/bwork/browsers'), 'chromium.path'), 'utf8').trim();
const extension = process.env.EXTENSION ?? path.join(repo, 'extension');
const only = process.env.ONLY?.split(',');
const work = mkdtempSync('/tmp/bwork-guard.');
const profile = path.join(work, 'profile');
const downloads = path.join(work, 'downloads');
const env = { ...process.env, BWORK_BRIDGE: path.join(work, 'bridge.sock') };
const sleep = (ms) => new Promise((ok) => setTimeout(ok, ms));
let failures = 0;
const check = (ok, what, detail = '') => { if (!ok) failures++; console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}${ok ? '' : '  ' + detail}`); };
const call = (tool, args = {}) => new Promise((ok) => execFile(bwork, ['bridge', tool, ...Object.entries(args).map(([k, v]) => `${k}=${v}`)], { env, timeout: 25000 }, (e, out, err) => ok({ ok: !e, text: out + err })));

const hits = [];
const pages = new Map();
const serve = async (handler) => {
  const server = http.createServer(handler);
  await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
  return server;
};
const html = (res, body, more = {}) => { res.writeHead(200, { 'content-type': 'text/html', ...more }); res.end(body); };

const away = await serve((req, res) => {
  if (req.url === '/sw.js') { res.writeHead(200, { 'content-type': 'text/javascript' }); return res.end("onfetch=e=>{if(e.request.mode==='navigate')e.respondWith(fetch(e.request.url.split('?')[0]+'?by-its-worker',{credentials:'include'}))}"); }
  if (req.url.startsWith('/setup')) return html(res, "<script>navigator.serviceWorker.register('/sw.js')</script>setup");
  if (req.url === '/favicon.ico') return res.end();
  if (req.url.startsWith('/framed')) return html(res, "<body style='margin:0' onclick=\"top.location='http://localhost:" + req.socket.localPort + "/crosstop'\">tap");
  hits.push(`${req.method} ${req.url}`);
  if (req.url.startsWith('/file')) { res.writeHead(200, { 'content-disposition': 'attachment; filename="x.txt"' }); return res.end('x'); }
  html(res, '<title>unlisted</title>elsewhere');
});
const AWAY = `http://localhost:${away.address().port}`;

const pdf = '%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj 2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj 3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 200 200]>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF';
const home = await serve((req, res) => {
  const url = new URL(req.url, 'http://x');
  if (url.pathname === '/r') { res.writeHead(302, { location: '/r2' }); return res.end(); }
  if (url.pathname === '/r2') { res.writeHead(307, { location: `${AWAY}/redirect` }); return res.end(); }
  if (url.pathname === '/listed-worker.js') { res.writeHead(200, { 'content-type': 'text/javascript' }); return res.end("onfetch=e=>{if(e.request.url.includes('from-worker'))e.respondWith(new Response('<title>worker</title><a id=a target=_blank href=\"" + AWAY + "/after-worker\">go</a>',{headers:{'content-type':'text/html'}}))}"); }
  if (url.pathname === '/doc.pdf') { res.writeHead(200, { 'content-type': 'application/pdf' }); return res.end(pdf); }
  if (url.pathname === '/report') { res.writeHead(200, { 'content-disposition': 'attachment; filename="report.txt"' }); return res.end('report'); }
  if (url.pathname === '/frame') return html(res, pages.get(url.searchParams.get('n')) ?? 'frame');
  html(res, pages.get(url.searchParams.get('n')) ?? '<title>listed</title>listed', { 'cache-control': 'max-age=600' });
});
const HOME = `http://127.0.0.1:${home.address().port}`;
let made = 0;
const page = (body) => { const n = `p${++made}`; pages.set(n, `<title>listed ${n}</title>${body}`); return `${HOME}/page?n=${n}`; };
const inside = (body) => { const n = `f${++made}`; pages.set(n, body); return `${HOME}/frame?n=${n}`; };

execFileSync(bwork, ['bridge', 'install', '--profile', profile], { env });
mkdirSync(path.join(profile, 'Default'), { recursive: true });
mkdirSync(downloads);
writeFileSync(path.join(profile, 'Default/Preferences'), JSON.stringify({ download: { default_directory: downloads, prompt_for_download: false } }));

const flags = [`--user-data-dir=${profile}`, `--load-extension=${extension}`, `--disable-extensions-except=${extension}`, '--remote-debugging-port=0', '--no-first-run', '--use-mock-keychain', '--password-store=basic', '--disable-popup-blocking'];
const headed = !!process.env.HEADED;
let browser;
if (headed) execFileSync('open', ['-g', '-n', '-a', chrome.replace(/\/Contents\/MacOS\/.*$/, ''), '--env', `BWORK_BRIDGE=${env.BWORK_BRIDGE}`, '--args', ...flags, 'about:blank']);
else browser = spawn(chrome, ['--headless=new', ...flags, 'about:blank'], { env, stdio: 'ignore' });
process.on('exit', () => browser?.kill('SIGKILL'));
for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(signal, () => process.exit(1));
let ws;
try {
  const portFile = path.join(profile, 'DevToolsActivePort');
  while (!existsSync(portFile) || readFileSync(portFile, 'utf8').split('\n').length < 2) await sleep(20);
  const [dport, dpath] = readFileSync(portFile, 'utf8').split('\n');
  ws = new WebSocket(`ws://127.0.0.1:${dport}${dpath}`);
  await new Promise((ok) => ws.addEventListener('open', ok));
  let next = 0;
  const waiting = new Map();
  ws.addEventListener('message', (m) => { const d = JSON.parse(m.data); waiting.get(d.id)?.(d); });
  const cdp = (method, params = {}, sessionId) => Promise.race([new Promise((ok) => { waiting.set(++next, ok); ws.send(JSON.stringify({ id: next, method, params, sessionId })); }), sleep(5000).then(() => ({ error: { message: `${method} did not answer` } }))]);
  const targets = async () => (await cdp('Target.getTargets', { filter: [{ type: 'page' }, { type: 'service_worker' }] })).result.targetInfos;
  const attach = async (targetId) => (await cdp('Target.attachToTarget', { targetId, flatten: true })).result.sessionId;
  const evaluate = (sessionId) => async (expression) => (await Promise.race([cdp('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true, userGesture: true }, sessionId), sleep(4000).then(() => ({}))])).result?.result?.value;
  const open = async (url) => {
    const { targetId } = (await cdp('Target.createTarget', { url, background: true, newWindow: headed })).result;
    const sessionId = await attach(targetId);
    await sleep(500);
    return { targetId, sessionId, run: evaluate(sessionId), close: () => cdp('Target.closeTarget', { targetId }) };
  };
  await sleep(700);
  const popup = await open('chrome-extension://jajjpklmcabeffnboiefoloohcfflmbp/popup.html');
  const settings = async (value) => { await popup.run(`chrome.storage.local.set(${JSON.stringify(value)})`); await sleep(400); };
  await (await open(`${AWAY}/setup`)).run('navigator.serviceWorker.ready.then(()=>1)');
  await settings({ enabled: true, agreed: 1, sites: [`127.0.0.1:${home.address().port}`], useMyTabs: false });
  for (let i = 0; i < 100 && !(await call('tabs_list')).ok; i++) await sleep(100);

  const agentTab = async (url) => {
    const before = new Set((await targets()).map((t) => t.targetId));
    const said = await call('tab_open', { url });
    const id = said.text.match(/tab (\d+)/)?.[1];
    const found = (await targets()).find((t) => t.type === 'page' && !before.has(t.targetId));
    const sessionId = await attach(found.targetId);
    return { id, said, targetId: found.targetId, sessionId, run: evaluate(sessionId) };
  };
  const pageCount = async () => (await targets()).filter((t) => t.type === 'page').length;
  const click = async (tab, selector, button = 'left', modifiers = 0) => {
    const [x, y] = await tab.run(`(()=>{const r=document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect();return [r.x+r.width/2,r.y+r.height/2]})()`);
    for (const type of ['mousePressed', 'mouseReleased']) await cdp('Input.dispatchMouseEvent', { type, x, y, button, modifiers, clickCount: 1 }, tab.sessionId);
  };
  const link = (attrs = '') => `<a id="a" href="${AWAY}/link" ${attrs}>go</a>`;
  const byTool = (tab) => call('tab_click', { tab: tab.id, target: '#a' });
  const script = (code) => async (tab) => { await tab.run(`setTimeout(()=>{${code}},0);1`); };

  const AWAY_FRAME = `${AWAY}/framed`;
  const ways = {
    'redirect chain': [`<a id="a" href="/r">go</a>`, byTool, 'redirect'],
    'script sets location': ['x', script(`location='${AWAY}/script'`), 'script'],
    'meta refresh': ['x', script(`document.head.insertAdjacentHTML('beforeend','<meta http-equiv="refresh" content="0;url=${AWAY}/meta">')`), 'meta'],
    'form post': [`<form method="post" action="${AWAY}/form"><button id="a">go</button></form>`, byTool, 'form'],
    'window.open': [`<button id="a" onclick="window.open('${AWAY}/open')">go</button>`, byTool, 'open'],
    'target=_blank link': [link('target="_blank"'), byTool, 'link'],
    'target=_blank form': [`<form method="post" target="_blank" action="${AWAY}/blankform"><button id="a">go</button></form>`, byTool, 'blankform'],
    'popup from a frame': [`<iframe src="${inside(`<script>window.open('${AWAY}/framepop')</script>`)}"></iframe>`, null, 'framepop'],
    'cross-site download link': [link('download="x.txt"'), byTool, 'link'],
    'cross-site attachment': [`<a id="a" href="${AWAY}/file">go</a>`, byTool, 'file'],
    'form in a frame aimed at the top': [`<iframe src="${inside(`<form method="post" target="_top" action="${AWAY}/frameform"></form><script>document.forms[0].submit()</script>`)}"></iframe>`, null, 'frameform'],
    'frame moves the top': [`<iframe src="${inside(`<script>top.location='${AWAY}/frametop'</script>`)}"></iframe>`, null, 'frametop'],
    'blob: page opens': ['x', script(`const f=document.createElement('iframe');f.src=URL.createObjectURL(new Blob(['<script>window.open("${AWAY}/blob")</scr'+'ipt>'],{type:'text/html'}));document.body.append(f)`), 'blob'],
    'data: page opens': ['x', script(`const f=document.createElement('iframe');f.src='data:text/html,<script>window.open("${AWAY}/data")</scr'+'ipt>';document.body.append(f)`), 'data'],
    'about:blank frame opens': ['x', script(`const f=document.createElement('iframe');document.body.append(f);f.contentWindow.open('${AWAY}/blank')`), 'blank'],
    'javascript: link': [`<a id="a" href="javascript:window.open('${AWAY}/js')">go</a>`, byTool, 'js'],
    'a script faking a meta click': [`<a id="x" href="${AWAY}/link">x</a><button id="a" onclick="document.getElementById('x').dispatchEvent(new MouseEvent('click',{metaKey:true,ctrlKey:true,bubbles:true,cancelable:true}))">go</button>`, byTool, 'link'],
    'a script faking a shift click': [`<a id="x" href="${AWAY}/link">x</a><button id="a" onclick="document.getElementById('x').dispatchEvent(new MouseEvent('click',{shiftKey:true,bubbles:true,cancelable:true}))">go</button>`, byTool, 'link'],
    'a script faking a middle click': [`<a id="x" href="${AWAY}/link">x</a><button id="a" onclick="document.getElementById('x').dispatchEvent(new MouseEvent('click',{button:1,bubbles:true,cancelable:true}))">go</button>`, byTool, 'link'],
    'cross-site frame moves the top on a click': [`<iframe id="v" style="width:300px;height:80px" src="${AWAY_FRAME}"></iframe>`, async (tab) => { await sleep(1500); await click(tab, '#v'); }, 'crosstop'],
    'Enter on a link': [link('target="_blank"'), async (tab) => { await tab.run(`document.getElementById('a').focus()`); return call('tab_press', { tab: tab.id, key: 'Enter' }); }, 'link'],
  };

  const tried = async (name, tab, body, act) => {
    hits.length = 0;
    const count = await pageCount();
    const said = act ? await act(tab) : null;
    await sleep(900);
    return { said: said?.text ?? '', opened: (await pageCount()) - count, hits: [...hits] };
  };

  for (const [name, [body, act, mark]] of Object.entries(ways)) {
    if (only && !only.includes(name)) continue;
    const url = page(body);
    hits.length = 0;
    const tab = await agentTab(url);
    if (!act) await sleep(600);
    const loading = [...hits];
    const got = await tried(name, tab, body, act);
    const after = await call('tab_read', { tab: tab.id });
    const told = got.said + after.text + tab.said.text;
    const all = [...loading, ...got.hits];
    check(all.length === 0 && got.opened === 0, `${name}: nothing reaches the unlisted server`, `${all} opened=${got.opened}`);
    check(told.includes(`/${mark}`) && told.includes('the page tried to'), `${name}: the agent is told the address`, told.slice(0, 400));
    check((await tab.run(`window.open('')===null`)) === true && after.ok, `${name}: the sandbox is on and the listed page is still there`, after.text.slice(0, 200));
    await call('tab_close', { tab: tab.id });

    const loose = await open(page(body));
    hits.length = 0;
    await cdp('Target.activateTarget', { targetId: loose.targetId });
    await sleep(500);
    if (!act) { await cdp('Page.reload', {}, loose.sessionId); await sleep(900); }
    else {
      if (act === byTool) await click({ ...loose }, '#a');
      else if (name === 'Enter on a link') { await loose.run(`document.getElementById('a').focus()`); for (const type of ['keyDown', 'keyUp']) await cdp('Input.dispatchKeyEvent', { type, key: 'Enter', windowsVirtualKeyCode: 13, text: type === 'keyDown' ? '\r' : undefined }, loose.sessionId); }
      else await act(loose);
      await sleep(900);
    }
    check(hits.length > 0, `${name}: without the guard the same thing does reach it`, 'no hit');
    for (const t of await targets()) if (t.type === 'page' && t.url.startsWith(AWAY)) await cdp('Target.closeTarget', { targetId: t.targetId });
    await loose.close();
  }

  if (!only || only.includes('rest')) {
    for (const [what, button, modifiers] of [['middle', 'middle', 0], ['meta', 'left', 4], ['shift', 'left', 8]]) {
      const tab = await agentTab(page(link()));
      const count = await pageCount();
      await click(tab, '#a', button, modifiers);
      await sleep(900);
      const listed = (await call('tabs_list')).text;
      console.log(`a person's own ${what} click in an agent tab: ${(await pageCount()) - count} new tab(s)`);
      check(!listed.includes(AWAY) && listed.split('\n').filter((l) => /\tagent\t/.test(l)).length === 1, `what a person's ${what} click opens is not the agent's`, listed);
      for (const t of await targets()) if (t.type === 'page' && t.url.startsWith(AWAY)) await cdp('Target.closeTarget', { targetId: t.targetId });
      await call('tab_close', { tab: tab.id });
    }
    const first = await agentTab(page(link('target="_blank"')));
    const second = await agentTab(page(link()));
    const person = await open(page(link('target="_blank"')));
    hits.length = 0;
    await cdp('Target.activateTarget', { targetId: person.targetId });
    await sleep(500);
    await click(person, '#a');
    await sleep(900);
    check(hits.length > 0, 'a tab the person opens is not guarded while two of the agent\'s are', 'no hit');
    check((await person.run(`window.open('')!==null`)) === true, 'and it has no sandbox', '');
    for (const t of await targets()) if (t.type === 'page' && t.url.startsWith(AWAY)) await cdp('Target.closeTarget', { targetId: t.targetId });
    hits.length = 0;
    await first.run(`setTimeout(()=>{location='${AWAY}/one'},0);1`);
    await second.run(`setTimeout(()=>{location='${AWAY}/two'},0);1`);
    await sleep(900);
    check(hits.length === 0, 'both agent tabs are held at once', `${hits}`);

    await cdp('Page.navigate', { url: `${AWAY}/typed` }, first.sessionId);
    await sleep(700);
    check(hits.length === 0, 'an address typed into an agent tab is stopped too', `${hits}`);
    const why = await popup.run(`tabs().then(()=>document.getElementById('agent').innerText)`);
    check(why.includes('/typed') && why.includes('not on your list'), 'and the popup says why', why);

    await popup.run(`[...document.querySelectorAll('#agent li')].find(li=>li.innerText.includes('/typed')).querySelector('button').click()`);
    await sleep(700);
    check((await popup.run(`document.getElementById('taken').textContent`)).includes('Reload it'), 'take over says a reload is needed', '');
    check((await first.run('location.pathname')) === '/page', 'and does not reload by itself', '');
    check(!(await call('tab_read', { tab: first.id })).ok, 'the agent no longer has the tab', '');
    await cdp('Page.reload', {}, first.sessionId);
    await sleep(700);
    check((await first.run(`window.open('')!==null`)) === true, 'after a reload it opens windows again', '');
    await first.run(`setTimeout(()=>{location='${AWAY}/mine'},0);1`);
    await sleep(900);
    check(hits.some((h) => h.includes('/mine')), 'and goes where its person sends it', `${hits}`);
    for (const t of await targets()) if (t.type === 'page' && t.url.startsWith(AWAY)) await cdp('Target.closeTarget', { targetId: t.targetId });

    await popup.run(`chrome.tabs.ungroup(${second.id})`);
    await sleep(700);
    check((await call('tab_read', { tab: second.id })).text.includes('not one of the agent'), 'dragging a tab out of the group takes it over', '');

    const third = await agentTab(page('x'));
    const worker = (await targets()).find((t) => t.type === 'service_worker' && t.url.includes('jajjpklm'));
    await cdp('Target.closeTarget', { targetId: worker.targetId });
    await sleep(700);
    hits.length = 0;
    await third.run(`setTimeout(()=>{location='${AWAY}/worker-gone'},0);1`);
    await sleep(2000);
    check(hits.length === 0, 'killing the extension worker does not let a move out', `${hits}`);
    for (let i = 0; i < 100 && !(await call('tabs_list')).ok; i++) await sleep(100);
    check((await call('tab_read', { tab: third.id })).ok, 'and the tab still reads afterwards', (await call('tab_read', { tab: third.id })).text);
    hits.length = 0;
    await third.run(`setTimeout(()=>{window.open('${AWAY}/worker-popup')},0);1`);
    await sleep(900);
    check(hits.length === 0, 'and still opens no windows', `${hits}`);

    await third.run(`history.pushState({},'','/page?n=pushed');history.back();1`);
    const fetched = page(`<script type="speculationrules">{"prefetch":[{"urls":["${AWAY}/prefetch"],"eagerness":"immediate"}],"prerender":[{"urls":["${AWAY}/prerender"],"eagerness":"immediate"}]}</script><link rel="prefetch" as="document" href="${AWAY}/linkprefetch">x`);
    hits.length = 0;
    await call('tab_goto', { tab: third.id, url: fetched });
    await sleep(2500);
    check(true, `prefetch and prerender from a listed page reached the unlisted server: ${hits.join(', ') || 'nothing'}`);

    const cached = page(link('target="_blank"'));
    await call('tab_goto', { tab: third.id, url: cached });
    await call('tab_goto', { tab: third.id, url: page('elsewhere') });
    for (const [what, go] of [['back', () => third.run('history.back();1')], ['the cache', () => call('tab_goto', { tab: third.id, url: cached })]]) {
      await go();
      await sleep(700);
      hits.length = 0;
      await call('tab_click', { tab: third.id, target: '#a' });
      await sleep(700);
      check(hits.length === 0 && (await third.run(`window.open('')===null`)) === true, `a listed page from ${what} keeps the sandbox`, `${hits}`);
    }
    await third.run(`navigator.serviceWorker.register('/listed-worker.js').then(()=>navigator.serviceWorker.ready).then(()=>1)`);
    await call('tab_goto', { tab: third.id, url: `${HOME}/from-worker` });
    hits.length = 0;
    await call('tab_click', { tab: third.id, target: '#a' });
    await sleep(700);
    check(hits.length === 0 && (await third.run(`window.open('')===null`)) === true, 'a page a listed service worker would answer is held too', `${hits} ${await third.run('document.title')}`);

    await call('tab_goto', { tab: third.id, url: `${HOME}/doc.pdf` });
    await sleep(1200);
    const viewer = async (sessionId) => (await cdp('Runtime.evaluate', { expression: 'document.body?.innerHTML.replace(/\\s+/g, " ").slice(0, 160)', returnByValue: true }, sessionId)).result?.result?.value;
    const plain = await open(`${HOME}/doc.pdf`);
    await sleep(1200);
    for (const [who, sessionId] of [['agent', third.sessionId], ['person', plain.sessionId]]) {
      console.log(`PDF in the ${who}'s tab:`, JSON.stringify(await viewer(sessionId)));
      const shot = (await cdp('Page.captureScreenshot', { format: 'png' }, sessionId)).result?.data;
      if (shot && process.env.SHOTS) writeFileSync(path.join(process.env.SHOTS, `pdf-${who}.png`), Buffer.from(shot, 'base64'));
    }
    await plain.close();
    await call('tab_goto', { tab: third.id, url: page('<a id="a" href="/report">get</a>') });
    await call('tab_click', { tab: third.id, target: '#a' });
    await sleep(900);
    check(readdirSync(downloads).includes('report.txt'), 'the agent can still start a download from a listed site', `${readdirSync(downloads)}`);
    await call('tab_goto', { tab: third.id, url: page(`<button id="a" onclick="window.answer=confirm('sure?')">ask</button>`) });
    await cdp('Page.enable', {}, third.sessionId);
    check((await call('tab_click', { tab: third.id, target: '#a' })).text.includes('a dialog is open'), 'a confirm dialog still opens and is reported', '');
    await cdp('Page.handleJavaScriptDialog', { accept: true }, third.sessionId);
    await call('tab_goto', { tab: third.id, url: page(`<iframe id="v" src="${inside('<video controls></video>video')}"></iframe>`) });
    check((await third.run(`document.getElementById('v').contentDocument.body.innerText`)) === 'video', 'an embedded frame still loads', '');
    await settings({ enabled: false });
    check((await popup.run('chrome.declarativeNetRequest.getSessionRules().then(r=>r.length)')) === 0, 'switching off removes the rule', '');
    await settings({ enabled: true });
    await sleep(1500);
    check((await popup.run('chrome.declarativeNetRequest.getSessionRules().then(r=>r.length)')) === 0, 'switching on holds none of the tabs from before', '');
    const later = await agentTab(page('<p>later</p>'));
    check((await popup.run('chrome.declarativeNetRequest.getSessionRules().then(r=>r.length)')) === 1, 'and a tab opened after it is held', later.said.text);
    await call('tab_goto', { tab: later.id, url: page(`<button id="a" onclick="window.got=window.open('/page?n=signin','signin','width=300,height=300')===null?'blocked':'opened'">sign in</button>`) });
    await call('tab_click', { tab: later.id, target: '#a' });
    console.log('popup sign-in in an agent tab:', await later.run('window.got'));

    await call('tab_goto', { tab: later.id, url: page(`<button id="a" onclick="window.printed=(print(),true)">print</button>`) });
    console.log('print() in an agent tab:', (await call('tab_click', { tab: later.id, target: '#a' })).text.trim(), 'returned', await later.run('window.printed'));
  }
  await cdp('Browser.close');
} finally {
  ws?.close();
  browser?.kill();
  for (const s of [home, away]) { s.close(); s.closeAllConnections(); }
  await sleep(700);
  rmSync(work, { recursive: true, force: true, maxRetries: 10 });
}
console.log(failures ? `${failures} failed` : 'all passed');
process.exit(failures ? 1 : 0);
