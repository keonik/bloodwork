import { execFile, execFileSync, spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';

const repo = process.cwd();
const bwork = process.env.BWORK ?? path.join(repo, 'build/bwork');
const chrome = readFileSync(path.join(process.env.BWORK_BROWSERS ?? path.join(os.homedir(), '.cache/bwork/browsers'), 'chromium.path'), 'utf8').trim();
const work = realpathSync(mkdtempSync('/tmp/bwork-tabs.'));
const profile = path.join(work, 'profile');
const home = path.join(work, 'home');
mkdirSync(path.join(home, 'Uploads'), { recursive: true });
writeFileSync(path.join(home, 'Uploads/note.txt'), 'a note\n');
const env = { ...process.env, BWORK_BRIDGE: path.join(work, 'bridge.sock'), HOME: home };
const sleep = (ms) => new Promise((ok) => setTimeout(ok, ms));
let failures = 0;
const check = (ok, what, detail = '') => { if (!ok) failures++; console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}${ok ? '' : '  ' + String(detail).replace(/\s+/g, ' ').slice(0, 300)}`); };
const call = (tool, args = {}) => new Promise((ok) => execFile(bwork, ['bridge', tool, ...Object.entries(args).map(([k, v]) => `${k}=${typeof v === 'string' ? v : JSON.stringify(v)}`)], { env, timeout: 70000 }, (e, out, err) => ok({ ok: !e, text: out + err })));

const server = http.createServer((req, res) => { res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); const fields = req.url.startsWith('/form') ? '<input id="text" value="as sent"><select id="pick"><option>S</option><option>L</option></select><input type="file" id="file">' : '';
  const asks = req.url.startsWith('/asks') ? '<script>addEventListener("beforeunload", (e) => { e.preventDefault(); e.returnValue = ""; })</script>' : '';
  res.end(`<title>${req.url.slice(1) || 'home'}</title><button onclick="alert(1)">Ask</button><button id="plain">Press</button>${fields}${asks}`); });
await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
const entry = `127.0.0.1:${server.address().port}`;
const url = `http://${entry}/`;

execFileSync(bwork, ['bridge', 'install', '--profile', profile], { env });
mkdirSync(path.join(profile, 'Default'), { recursive: true });
const browser = spawn(chrome, ['--headless=new', `--user-data-dir=${profile}`, `--load-extension=${repo}/extension`, `--disable-extensions-except=${repo}/extension`, '--remote-debugging-port=0', '--no-first-run', '--use-mock-keychain', '--password-store=basic', 'about:blank'], { env, stdio: 'ignore' });
process.on('exit', () => browser.kill('SIGKILL'));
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
  const cdp = (method, params = {}, sessionId) => Promise.race([new Promise((ok) => { waiting.set(++next, ok); ws.send(JSON.stringify({ id: next, method, params, sessionId })); }), sleep(8000).then(() => ({}))]);
  const pages = async () => (await cdp('Target.getTargets')).result.targetInfos.filter((t) => t.type === 'page' && t.url.startsWith(url)).map((t) => t.url.slice(url.length));
  await sleep(700);
  const { targetId } = (await cdp('Target.createTarget', { url: 'chrome-extension://jajjpklmcabeffnboiefoloohcfflmbp/popup.html' })).result;
  const session = (await cdp('Target.attachToTarget', { targetId, flatten: true })).result.sessionId;
  const popup = async (expression) => (await cdp('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true }, session)).result?.result?.value;
  await sleep(900);
  await popup(`chrome.storage.local.set(${JSON.stringify({ enabled: true, agreed: 1, sites: [entry], useMyTabs: false })})`);
  await sleep(900);

  await cdp('Target.createTarget', { url: `${url}person` });
  const ids = new Map();
  const open = async (name) => {
    const said = await call('tab_open', { url: `${url}${name}` });
    ids.set(name, said.text.match(/tab (\d+)/)?.[1]);
    await sleep(400);
    return said.text;
  };
  const here = async () => (await pages()).sort().join();
  const listed = (...names) => names.sort().join();

  for (let i = 1; i <= 8; i++) await open(`t${i}`);
  check((await here()) === listed('person', ...[1, 2, 3, 4, 5, 6, 7, 8].map((i) => `t${i}`)), 'eight of the agent\'s tabs all stay', await here());
  await call('tab_read', { tab: ids.get('t1') });
  const ninth = await open('t9');
  check(ninth.includes(`closed tab ${ids.get('t2')}`) && (await here()) === listed('person', ...[1, 3, 4, 5, 6, 7, 8, 9].map((i) => `t${i}`)), 'a ninth closes the one unused longest, not the oldest one just used, and says so', `${ninth} ${await here()}`);

  await popup(`chrome.runtime.sendMessage({takeOver:${ids.get('t3')}})`);
  await sleep(700);
  await call('tab_click', { tab: ids.get('t4'), target: 'text=Ask' });
  for (let i = 10; i <= 20; i++) await open(`t${i}`);
  const left = await pages();
  check(left.includes('person') && left.includes('t3'), 'a tab taken over and a tab the person opened are never closed', left.join());
  check(left.includes('t4'), 'a tab with a dialog open is passed over', left.join());
  check(left.filter((n) => n !== 'person' && n !== 't3').length === 8 && left.includes('t20'), 'eight of the agent\'s stay, the newest among them', left.join());
  const gone = await call('tab_read', { tab: ids.get('t5') });
  check(!gone.ok, 'a closed tab is not read', gone.text);

  await popup('chrome.storage.local.set({useMyTabs:true})');
  await sleep(900);
  await open('t21');
  check((await pages()).includes('person') && (await pages()).includes('t3'), 'with use my tabs on, still only the agent\'s own are closed', await here());
  await popup('chrome.storage.local.set({useMyTabs:false})');

  const targets = async () => (await cdp('Target.getTargets')).result.targetInfos;
  const reset = async () => {
    for (const t of await targets()) if (t.type === 'page' && t.url.startsWith(url) && t.url !== `${url}person`) await cdp('Target.closeTarget', { targetId: t.targetId });
    await sleep(900);
    ids.clear();
  };
  const at = async (name) => (await cdp('Target.attachToTarget', { targetId: (await targets()).find((t) => t.url === `${url}${name}`).targetId, flatten: true })).result.sessionId;
  const read = async (name) => (await call('tab_read', { tab: ids.get(name) })).ok;
  const ok = (said) => { if (!said.ok) check(false, 'setting up', said.text); };

  await reset();
  const press = async (id) => { await popup(`document.getElementById('${id}').click()`); await sleep(1500); };
  await popup('location.reload()');
  await sleep(900);
  await press('files');
  await popup(`document.getElementById('folder').value='~/Uploads'`);
  await press('files-check');
  await press('files-yes');

  for (const name of ['form?typed', 'form?picked', 'form?sent', 'form?moved', 'form?byhand', 'asks']) await open(name);
  ok(await call('tab_type', { tab: ids.get('form?typed'), target: '#text', text: 'a draft' }));
  ok(await call('tab_select', { tab: ids.get('form?picked'), target: '#pick', value: 'L' }));
  ok(await call('tab_upload', { tab: ids.get('form?sent'), target: '#file', file: 'note.txt' }));
  ok(await call('tab_type', { tab: ids.get('form?moved'), target: '#text', text: 'gone with the page' }));
  ok(await call('tab_goto', { tab: ids.get('form?moved'), url: `${url}later` }));
  await cdp('Runtime.evaluate', { expression: "document.getElementById('text').value='typed by a person'" }, await at('form?byhand'));
  ok(await call('tab_click', { tab: ids.get('asks'), target: '#plain' }));
  let last = '';
  for (let i = 1; i <= 12; i++) last = await open(`p${i}`);
  const now = await pages();
  for (const [name, what] of [['form?typed', 'typed into'], ['form?picked', 'with a choice made'], ['form?sent', 'given a file'], ['form?byhand', 'a person wrote in'], ['asks', 'that asks before unloading']]) check(now.includes(name), `a tab ${what} is left open`, now.join());
  check(!now.includes('later') && !now.includes('form?moved'), 'a tab that moved on after being typed into is closed like any other', now.join());
  check(await read('asks'), 'and no leave-page question was raised in the one that asks', (await call('tab_read', { tab: ids.get('asks') })).text);
  check(now.filter((n) => n !== 'person').length === 8 && last.includes('closed tab'), 'the rest are closed down to eight', `${now.join()} ${last}`);

  await reset();
  for (let i = 1; i <= 8; i++) { await open(`form?${i}`); ok(await call('tab_type', { tab: ids.get(`form?${i}`), target: '#text', text: 'x' })); }
  const full = await open('form?9');
  check(full.includes("9 of the agent's tabs are open, over the limit of 8") && !full.includes('closed tab') && (await pages()).length === 10, 'when nothing may be closed the answer says more than eight are open', full);

  await reset();
  for (let i = 1; i <= 8; i++) await open(`w${i}`);
  ok(await call('tab_read', { tab: ids.get('w1') }));
  const worker = async () => (await targets()).find((t) => t.type === 'service_worker' && t.url.includes('jajjpklmcabeffnboiefoloohcfflmbp'));
  const inWorker = async (expression) => (await cdp('Runtime.evaluate', { expression, returnByValue: true }, (await cdp('Target.attachToTarget', { targetId: (await worker()).targetId, flatten: true })).result.sessionId)).result?.result?.value;
  await inWorker('globalThis.before=1');
  await cdp('Target.closeTarget', { targetId: (await worker()).targetId });
  await sleep(1500);
  await popup('location.reload()');
  await sleep(900);
  await popup(`chrome.runtime.sendMessage('status')`);
  for (let i = 0; i < 40 && !(await call('tabs_list')).ok; i++) await sleep(250);
  check((await inWorker('typeof globalThis.before')) === 'undefined', 'the service worker was restarted');
  await open('w9');
  const after = await pages();
  check(after.includes('w1') && !after.includes('w2'), 'after a restart of the worker the order of use still holds', after.join());

  await reset();
  for (let i = 1; i <= 8; i++) await open(`v${i}`);
  const inFront = () => popup(`chrome.tabs.get(${ids.get('v1')}).then(async(t)=>{await chrome.windows.update(t.windowId,{focused:true});await chrome.tabs.update(t.id,{active:true});return (await chrome.windows.get(t.windowId)).focused})`);
  check(await inFront(), 'the agent\'s window can be given focus');
  await sleep(500);
  await open('v9');
  const frontmost = (name) => popup(`chrome.tabs.get(${ids.get(name)}).then((t)=>t.active)`);
  check((await frontmost('v1')) && !(await frontmost('v9')), 'with the agent window focused a new tab opens behind the one in front', '');
  const seen = await pages();
  check(seen.includes('v1') && !seen.includes('v2'), 'the tab the person was looking at when another opened is passed over', seen.join());

  await reset();
  await Promise.all([open('c1'), open('c2')]);
  check((await read('c1')) && (await read('c2')), 'two first tabs opened at once are both the agent\'s', (await call('tabs_list')).text);
  for (let i = 3; i <= 8; i++) await open(`c${i}`);
  await Promise.all([open('c9'), open('c10')]);
  const rows = (await call('tabs_list')).text.split('\n').filter((l) => l.includes('\tagent\t'));
  const shown = (await pages()).filter((n) => n !== 'person');
  check((await read('c9')) && (await read('c10')) && rows.length === shown.length && shown.length === 8, 'two opened at once at the limit: none is dropped from the agent\'s list and eight stay', `${rows.length} listed, ${shown.join()}`);

  const enable = (enabled) => popup(`chrome.storage.local.set({enabled:${enabled}})`);
  const cancel = () => inWorker(`(async()=>{for(const t of await chrome.debugger.getTargets())if(t.attached&&t.tabId){await chrome.debugger.detach({tabId:t.tabId}).catch(()=>{});chrome.debugger.onDetach.dispatch({tabId:t.tabId},'canceled_by_user')}})()`);
  for (const [how, cut, pause] of [['switched off', () => enable(false), 1500], ['switched off and on at once', () => enable(false), 0], ['Cancel on the debugging bar', cancel, 1500]]) {
    await reset();
    for (const name of ['x1', 'x2', 'x3']) await open(name);
    const old = await popup(`chrome.tabs.get(${ids.get('x1')}).then((t)=>t.windowId)`);
    await cut();
    await sleep(pause);
    const shut = pause ? await popup("chrome.storage.local.get('enabled').then((s)=>s.enabled)") : false;
    check(shut === false && (await pages()).filter((n) => /^x\d$/.test(n)).length === 3, `${how}: the bridge is off and the tabs stay open`, `${shut} ${await here()}`);
    await enable(true);
    for (let i = 0; i < 40 && !(await call('tabs_list')).ok; i++) await sleep(250);
    const list = (await call('tabs_list')).text;
    check(!list.includes('\tagent\t'), `${how}, then on: none is the agent's`, list);
    const tries = [];
    for (const name of ['x1', 'x2', 'x3']) tries.push(await call('tab_click', { tab: ids.get(name), target: '#plain' }));
    check(tries.every((t) => !t.ok && t.text.includes("not one of the agent's tabs")), `${how}, then on: a click on each is refused`, tries.map((t) => t.text).join());
    const grouped = await popup(`Promise.all([${['x1', 'x2', 'x3'].map((n) => ids.get(n))}].map((id)=>chrome.tabs.get(id).then((t)=>t.groupId))).then(String)`);
    check(grouped === '-1,-1,-1', `${how}: they are out of the bwork group`, grouped);
    await open('fresh');
    const made = await popup(`chrome.tabs.get(${ids.get('fresh')}).then((t)=>t.windowId)`);
    check((await read('fresh')) && made !== old && (await call('tabs_list')).text.split('\tagent\t').length === 2, `${how}, then on: a tab it opens is its only one, in a window of its own`, `${made} ${old}`);
  }
} finally {
  ws?.close();
  browser.kill();
  await new Promise((ok) => (browser.exitCode === null ? browser.once('exit', ok) : ok()));
  server.close();
  rmSync(work, { recursive: true, force: true, maxRetries: 10 });
}
console.log(failures ? `${failures} FAILED` : 'all passed');
process.exit(failures ? 1 : 0);
