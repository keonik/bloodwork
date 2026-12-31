import { execFile, execFileSync, spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';

console.log('This test opens a real window and needs a macOS login session: headless Chromium delivers input to background tabs, so it passes either way.');
const repo = process.cwd();
const bwork = process.env.BWORK ?? path.join(repo, 'build/bwork');
const chrome = readFileSync(path.join(process.env.BWORK_BROWSERS ?? path.join(os.homedir(), '.cache/bwork/browsers'), 'chromium.path'), 'utf8').trim();
const work = mkdtempSync('/tmp/bwork-front.');
const profile = path.join(work, 'profile');
const env = { ...process.env, BWORK_BRIDGE: path.join(work, 'bridge.sock') };
const sleep = (ms) => new Promise((ok) => setTimeout(ok, ms));
let failures = 0;
const check = (ok, what, detail = '') => { if (!ok) failures++; console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}${ok ? '' : '  ' + String(detail).replace(/\s+/g, ' ').slice(0, 300)}`); };
const call = (tool, args = {}) => new Promise((ok) => execFile(bwork, ['bridge', tool, ...Object.entries(args).map(([k, v]) => `${k}=${typeof v === 'string' ? v : JSON.stringify(v)}`)], { env, timeout: 70000 }, (e, out, err) => ok({ ok: !e, text: out + err })));

let got = [];
const rows = Array.from({ length: 60 }, (_, i) => `<p style="height:120px"><button id="b${i}">Row ${i}</button></p>`).join('');
const reporter = "<script>for(const t of ['pointerdown','pointerup','click','keydown','keyup','input'])addEventListener(t,()=>fetch('/ev?'+location.pathname.slice(1)+location.search+':'+t),true)</script>";
const PAGES = {
  '/plain': '<button id="b">Press</button> <input id="i">',
  '/covered': '<button id="b" style="position:relative;width:200px;height:50px">Press<span style="position:absolute;inset:0"></span></button>',
  '/stops': "<button id=\"b\">Press</button><script>for(const t of ['pointerdown','click','keydown'])addEventListener(t,(e)=>e.stopImmediatePropagation(),true)</script>",
  '/leaves': '<button id="b" onpointerdown="location.href=\'/plain\'">Press</button>',
  '/feed': `${rows}<button id="last">Load more</button>`,
  '/rows': `<script>addEventListener('click',(e)=>fetch('/ev?rows:'+e.target.id),true)</script>${rows}`,
  '/busy-press': '<button id="b">Press</button>',
  '/busy-key': '<input id="i" autofocus>',
  '/asks-press': '<button id="b" onmousedown="alert(\'on mousedown\')">Press</button>',
  '/asks-click': '<button id="b" onclick="confirm(\'on click\')">Press</button>',
  '/asks-key': '<input id="i" autofocus><script>addEventListener("keydown",()=>alert("on keydown"))</script>',
};
const server = http.createServer((req, res) => {
  if (req.url.startsWith('/ev?')) { got.push(req.url.slice(4)); res.writeHead(204); return res.end(); }
  res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
  res.end(`<title>${req.url.slice(1)}</title>${reporter}${PAGES[new URL(req.url, 'http://x').pathname] ?? ''}`);
});
await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
const entry = `127.0.0.1:${server.address().port}`;
const url = (name) => `http://${entry}/${name}`;

execFileSync(bwork, ['bridge', 'install', '--profile', profile], { env });
mkdirSync(path.join(profile, 'Default'), { recursive: true });
const mine = () => execFileSync('/bin/ps', ['-ax', '-o', 'pid=,command='], { encoding: 'utf8' }).split('\n').filter((l) => l.includes(`--user-data-dir=${profile}`) && !l.includes('--type=')).map((l) => Number(l.trim().split(' ')[0]));
const stop = () => { for (const pid of mine()) try { process.kill(pid, 'SIGKILL'); } catch {} };
process.on('exit', stop);
for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(signal, () => process.exit(1));
execFileSync('open', ['-g', '-n', '-a', chrome.replace(/\/Contents\/MacOS\/.*$/, ''), '--env', `BWORK_BRIDGE=${env.BWORK_BRIDGE}`, '--args', `--user-data-dir=${profile}`, `--load-extension=${repo}/extension`, `--disable-extensions-except=${repo}/extension`, '--remote-debugging-port=0', '--no-first-run', '--use-mock-keychain', '--password-store=basic', 'about:blank']);
let ws;
try {
  const portFile = path.join(profile, 'DevToolsActivePort');
  while (!existsSync(portFile) || readFileSync(portFile, 'utf8').split('\n').length < 2) await sleep(50);
  const [dport, dpath] = readFileSync(portFile, 'utf8').split('\n');
  ws = new WebSocket(`ws://127.0.0.1:${dport}${dpath}`);
  await new Promise((ok) => ws.addEventListener('open', ok));
  let next = 0;
  const waiting = new Map();
  ws.addEventListener('message', (m) => { const d = JSON.parse(m.data); waiting.get(d.id)?.(d); });
  const cdp = (method, params = {}, sessionId) => Promise.race([new Promise((ok) => { waiting.set(++next, ok); ws.send(JSON.stringify({ id: next, method, params, sessionId })); }), sleep(8000).then(() => ({}))]);
  await sleep(1500);
  const { targetId } = (await cdp('Target.createTarget', { url: 'chrome-extension://jajjpklmcabeffnboiefoloohcfflmbp/popup.html', background: true })).result;
  const session = (await cdp('Target.attachToTarget', { targetId, flatten: true })).result.sessionId;
  const popup = async (expression) => (await cdp('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true }, session)).result?.result?.value;
  await sleep(900);
  const settings = async (value) => { await popup(`chrome.storage.local.set(${JSON.stringify(value)})`); await sleep(900); };
  await settings({ enabled: true, agreed: 1, sites: [entry], useMyTabs: false });
  await sleep(1500);

  const worker = (await cdp('Target.getTargets')).result.targetInfos.find((t) => t.type === 'service_worker' && t.url.includes('jajjpklmcabeffnboiefoloohcfflmbp'));
  const inside = (await cdp('Target.attachToTarget', { targetId: worker.targetId, flatten: true })).result.sessionId;
  const inWorker = async (expression) => (await cdp('Runtime.evaluate', { expression, returnByValue: true }, inside)).result?.result?.value;
  await inWorker("{const send=chrome.debugger.sendCommand.bind(chrome.debugger);chrome.debugger.sendCommand=async(t,m,p)=>{const r=await send(t,m,p);if(globalThis.busy&&/^(mousePressed|keyDown|rawKeyDown)$/.test(p?.type)){globalThis.busy=false;send(t,'Runtime.evaluate',{expression:'{const s=performance.now();while(performance.now()-s<1500);}'})}return r}}");
  const close = (id) => popup(`chrome.tabs.remove(${id})`);
  const open = async (name) => (await call('tab_open', { url: url(name) })).text.match(/tab (\d+)/)?.[1];
  const front = (id) => popup(`chrome.tabs.get(${id}).then((t)=>chrome.tabs.query({windowId:t.windowId,active:true})).then((t)=>t[0].id)`);
  const heard = async (act) => { await sleep(400); got = []; const said = await act(); await sleep(900); return { said, got: got.join() }; };
  const lands = async (what, act, events) => {
    const r = await heard(act);
    check(r.said.ok && events.every((e) => r.got.includes(e)), what, `${r.said.text} got [${r.got}]`);
  };

  const first = await open('plain?first');
  const top = await open('plain?top');
  const fresh = async (tab, name) => { await popup(`chrome.tabs.update(${top},{active:true})`); await call('tab_goto', { tab, url: url(name) }); await sleep(800); };
  const watch = () => popup('globalThis.moved=0;if(!globalThis.watching){globalThis.watching=true;chrome.tabs.onActivated.addListener(()=>{globalThis.moved++})}');
  const switches = () => popup('globalThis.moved');
  await popup(`chrome.tabs.update(${top},{active:true})`);
  for (const [what, target] of [['by CSS', '#b'], ['by text', 'text=Press']]) {
    await fresh(first, 'plain?first');
    await watch();
    await lands(`a page loaded while its tab was behind is clicked ${what}`, () => call('tab_click', { tab: first, target }), ['plain?first:pointerdown', 'plain?first:click']);
  }
  await fresh(first, 'plain?first');
  const snapshot = (await call('tab_snapshot', { tab: first })).text.match(/button "Press" \[ref=(\d+)\]/)?.[1];
  await lands('and by ref', () => call('tab_click', { tab: first, target: `ref=${snapshot}` }), ['plain?first:click']);
  check((await front(first)) === Number(top) && (await switches()) === 0, 'and no tab was switched to do it', `${await front(first)} ${await switches()}`);
  await fresh(first, 'plain?first');
  await lands('a key reaches it', () => call('tab_press', { tab: first, key: 'x' }), ['plain?first:keydown']);
  await fresh(first, 'plain?first');
  await lands('typed text reaches it', () => call('tab_type', { tab: first, target: '#i', text: 'a' }), ['plain?first:input']);
  await fresh(first, 'plain?first');
  await lands('steps reach it', () => call('tab_steps', { tab: first, steps: [{ do: 'click', target: '#b' }, { do: 'press', key: 'x' }] }), ['plain?first:click', 'plain?first:keydown']);
  const painted = await open('plain?painted');
  await popup(`chrome.tabs.update(${top},{active:true})`);
  await lands('a tab painted before it went behind is clicked', () => call('tab_click', { tab: painted, target: '#b' }), ['plain?painted:click']);
  await fresh(first, 'covered');
  await lands('a button under its own layer is clicked in a back tab', () => call('tab_click', { tab: first, target: '#b' }), ['covered:click']);

  await fresh(first, 'stops');
  const quiet = await call('tab_click', { tab: first, target: '#b' });
  const key = await call('tab_press', { tab: first, key: 'x' });
  check(quiet.ok && key.ok, 'a page that stops its events is not told apart from one that got them', `${quiet.text} ${key.text}`);
  await fresh(first, 'leaves');
  const left = await heard(() => call('tab_click', { tab: first, target: '#b' }));
  check(left.said.ok && left.got.includes('leaves:pointerdown'), 'a press that moves the page at once is reported as done', `${left.said.text} [${left.got}]`);

  for (const [name, tool, args, said] of [['asks-press', 'tab_click', { target: '#b' }, 'press'], ['asks-click', 'tab_click', { target: '#b' }, 'press'], ['asks-key', 'tab_press', { key: 'x' }, 'key']]) {
    const tab = await open(name);
    await popup(`chrome.tabs.update(${top},{active:true})`);
    await sleep(500);
    const r = await call(tool, { tab, ...args });
    check(!r.ok && r.text.includes(`the ${said} arrived`) && r.text.includes('a dialog is open') && !r.text.includes('not confirmed') && !r.text.includes('nothing was pressed'), `a dialog opened by the ${said} itself (${name}) is said, with the ${said} as arrived`, r.text);
    await close(tab);
  }

  for (const [name, tool, args, events] of [['busy-press', 'tab_click', { target: '#b' }, ['pointerdown', 'pointerup', 'click']], ['busy-key', 'tab_press', { key: 'x' }, ['keydown', 'keyup']]]) {
    const tab = await open(name);
    await popup(`chrome.tabs.update(${top},{active:true})`);
    await sleep(500);
    got = [];
    await inWorker('globalThis.busy=true');
    const r = await call(tool, { tab, ...args });
    await sleep(2500);
    check((await inWorker('globalThis.busy')) === false, `${name} was made busy`, '');
    const count = events.map((e) => got.filter((g) => g === `${name}:${e}`).length);
    check(count.every((n) => n === 1), `a page busy on the press (${name}) gets it once, down and up`, `${events} ${count}`);
    check(!r.ok && r.text.includes('not confirmed'), `and ${name} is answered as not confirmed`, r.text);
    await close(tab);
  }

  await popup(`chrome.tabs.update(${top},{active:true})`);
  await inWorker("{const get=globalThis.windowGet=chrome.windows.get.bind(chrome.windows);chrome.windows.get=async(...a)=>({...await get(...a),focused:true})}");
  const behind = await open('plain?behind');
  check((await front(behind)) === Number(top), 'with the agent window focused a new tab opens behind the front one', `${await front(behind)} ${top} ${behind}`);
  await lands('a click arrives in that new tab', () => call('tab_click', { tab: behind, target: '#b' }), ['plain?behind:click']);
  await lands('and a key', () => call('tab_press', { tab: behind, key: 'x' }), ['plain?behind:keydown']);
  check((await front(behind)) === Number(top), 'and the front tab is still in front', await front(behind));
  await inWorker('{chrome.windows.get=globalThis.windowGet}');
  const ahead = await open('plain?ahead');
  check((await front(ahead)) === Number(ahead), 'with the window not focused a new tab is in front, as before', await front(ahead));
  await close(behind);
  await close(ahead);

  await fresh(first, 'plain?quick');
  for (const [what, tool, args, events] of [['click', 'tab_click', { target: '#b' }, ['pointerdown', 'pointerup', 'click']], ['key', 'tab_press', { key: 'x' }, ['keydown', 'keyup']]]) {
    let took = 0;
    const r = await heard(async () => { const from = Date.now(); const said = await call(tool, { tab: first, ...args }); took = Date.now() - from; return said; });
    check(r.said.ok && took < 2000, `a ${what} in a hidden page does not wait for the page to be drawn by itself`, `${took} ms ${r.said.text}`);
    check(events.every((e) => r.got.split(',').filter((g) => g === `plain?quick:${e}`).length === 1), `and arrives exactly once`, r.got);
  }
  await fresh(first, 'plain?claims');
  const claims = (await cdp('Target.getTargets')).result.targetInfos.find((t) => t.url === url('plain?claims'));
  const claimed = (await cdp('Target.attachToTarget', { targetId: claims.targetId, flatten: true })).result.sessionId;
  const { frame: root } = (await cdp('Page.getFrameTree', {}, claimed)).result.frameTree;
  const { executionContextId: contextId } = (await cdp('Page.createIsolatedWorld', { frameId: root.id, worldName: 'bwork' }, claimed)).result;
  await inWorker("{const send=globalThis.sendPlain=chrome.debugger.sendCommand.bind(chrome.debugger);globalThis.undrawn=0;chrome.debugger.sendCommand=async(t,m,p)=>{const r=await send(t,m,p);if(m==='Runtime.callFunctionOn'&&r.result?.value==='not drawn')globalThis.undrawn++;return r}}");
  const hides = (await cdp('Runtime.evaluate', { contextId, returnByValue: true, expression: "{const was=document.hidden;Object.defineProperty(document,'hidden',{get:()=>false});[was,document.hidden].join()}" }, claimed)).result?.result?.value;
  const stuck = await heard(() => call('tab_click', { tab: first, target: '#b' }));
  check(hides === 'true,false' && (await inWorker('undrawn')) === 1 && stuck.said.ok && stuck.got.split(',').filter((g) => g === 'plain?claims:click').length === 1, 'a page that says it is in view but makes no frame is drawn, then clicked once', `${hides} ${await inWorker('undrawn')} ${stuck.said.text} [${stuck.got}]`);
  await inWorker('chrome.debugger.sendCommand=sendPlain;0');
  await popup(`chrome.tabs.setZoom(${top},1.5)`);
  await inWorker('chrome.windows.get=async(...a)=>({...await windowGet(...a),focused:true});0');
  const feed = await open('feed');
  await lands('at 150% zoom the first click in a new tab behind the front one reaches the end of a long page', () => call('tab_click', { tab: feed, target: 'text=Load more' }), ['feed:click']);
  const list = await open('rows');
  await lands('and a row in the middle is the one pressed', () => call('tab_click', { tab: list, target: '#b30' }), ['rows:b30']);
  check((await front(list)) === Number(top), 'and the front tab stays in front', await front(list));
  await inWorker('chrome.windows.get=windowGet;0');
  await popup(`chrome.tabs.setZoom(${top},1)`);
  await close(feed);
  await close(list);

  const other = await open('plain?other');
  await fresh(first, 'plain?first');
  await fresh(other, 'plain?other');
  await watch();
  const both = await heard(async () => { const said = await Promise.all([first, other].map((tab) => call('tab_click', { tab, target: '#b' }))); return { ok: said.every((s) => s.ok), text: said.map((s) => s.text).join(' ') }; });
  check(both.said.ok && both.got.includes('plain?first:click') && both.got.includes('plain?other:click') && (await switches()) === 0, 'two clicks at once in one window both land with no tab switched', `${both.said.text} [${both.got}]`);

  await fresh(first, 'plain?first');
  const window = await popup(`chrome.tabs.get(${first}).then((t)=>t.windowId)`);
  await popup(`chrome.windows.update(${window},{state:'minimized'})`);
  await sleep(1500);
  await lands('a click lands in a minimised window', () => call('tab_click', { tab: first, target: '#b' }), ['plain?first:click']);
  check((await popup(`chrome.windows.get(${window}).then((w)=>w.state+w.focused)`)) === 'minimizedfalse', 'and the window stays minimised', '');
  await popup(`chrome.windows.update(${window},{state:'normal',focused:false})`);

  await settings({ useMyTabs: true });
  const theirs = await popup(`chrome.tabs.query({url:'chrome-extension://*/*'}).then((t)=>chrome.tabs.create({windowId:t[0].windowId,url:'${url('plain?theirs')}',active:false})).then((t)=>t.id)`);
  const looking = await front(theirs);
  await sleep(1500);
  await lands('a tab of the person\'s own that was never in front is clicked', () => call('tab_click', { tab: String(theirs), target: '#b' }), ['plain?theirs:click']);
  check((await front(theirs)) === looking, 'and what they are looking at is not switched', await front(theirs));
  await settings({ useMyTabs: false });

  await fresh(first, 'plain?deaf');
  const page = (await cdp('Target.getTargets')).result.targetInfos.find((t) => t.url === url('plain?deaf'));
  const deaf = (await cdp('Target.attachToTarget', { targetId: page.targetId, flatten: true })).result.sessionId;
  await cdp('Input.setIgnoreInputEvents', { ignore: true }, deaf);
  for (const [what, act] of [['click', () => call('tab_click', { tab: first, target: '#b' })], ['key', () => call('tab_press', { tab: first, key: 'x' })], ['step', () => call('tab_steps', { tab: first, steps: [{ do: 'click', target: '#b' }] })]]) {
    const r = await heard(act);
    check(!r.said.ok && r.said.text.includes('nothing was pressed') && !r.got.includes('deaf'), `a ${what} the page never gets is not reported as done`, `${r.said.text} [${r.got}]`);
  }
  await cdp('Target.detachFromTarget', { sessionId: deaf });

  const mcp = spawn(bwork, ['mcp', '--browser', 'real', '--small'], { env, stdio: ['pipe', 'pipe', 'inherit'] });
  let out = '';
  mcp.stdout.on('data', (d) => { out += d; });
  let asked = 0;
  const small = async (name, args = {}) => {
    const n = ++asked;
    mcp.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id: n, method: 'tools/call', params: { name, arguments: args } })}\n`);
    for (let i = 0; i < 600; i++) {
      const found = out.split('\n').filter((l) => l.endsWith('}')).map((l) => JSON.parse(l)).find((x) => x.id === n);
      if (found) return { ok: !found.result.isError, text: found.result.content[0].text };
      await sleep(50);
    }
    return { ok: false, text: 'no answer' };
  };
  const seen = await small('goto', { url: url('plain?small') });
  await popup(`chrome.tabs.update(${top},{active:true})`);
  await small('goto', { url: url('plain?small') });
  await sleep(800);
  await lands('a small tools click lands in a back tab', () => small('click', { ref: seen.text.match(/\b(e\d+) button "Press"/)?.[1] }), ['plain?small:click']);
  mcp.stdin.end();
} finally {
  ws?.close();
  stop();
  server.close();
  await sleep(1000);
  rmSync(work, { recursive: true, force: true, maxRetries: 10 });
}
console.log(failures ? `${failures} FAILED` : 'all passed');
process.exit(failures ? 1 : 0);
