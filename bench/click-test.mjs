import { execFile, execFileSync, spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';

const repo = process.cwd();
const bwork = process.env.BWORK ?? path.join(repo, 'build/bwork');
const chrome = readFileSync(path.join(process.env.BWORK_BROWSERS ?? path.join(os.homedir(), '.cache/bwork/browsers'), 'chromium.path'), 'utf8').trim();
const work = mkdtempSync('/tmp/bwork-click.');
const profile = path.join(work, 'profile');
const env = { ...process.env, BWORK_BRIDGE: path.join(work, 'bridge.sock') };
const sleep = (ms) => new Promise((ok) => setTimeout(ok, ms));
let failures = 0;
const check = (ok, what, detail = '') => { if (!ok) failures++; console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}${ok ? '' : '  ' + String(detail).replace(/\s+/g, ' ').slice(0, 300)}`); };
const call = (tool, args = {}) => new Promise((ok) => execFile(bwork, ['bridge', tool, ...Object.entries(args).map(([k, v]) => `${k}=${typeof v === 'string' ? v : JSON.stringify(v)}`)], { env, timeout: 70000 }, (e, out, err) => ok({ ok: !e, text: out + err })));

const PAGE = `<!doctype html><title>clicks</title><style>body{margin:0;font:14px system-ui}section{position:relative;margin:20px;height:60px}button{width:200px;height:50px;position:relative}.over{position:absolute;background:rgba(0,0,0,.2)}#bar{position:fixed;left:0;right:0;bottom:0;height:40px;background:#333;z-index:5}#top{position:fixed;left:0;right:0;top:0;height:60px;background:#444;z-index:5}</style>
<div id="top">header</div>
<section><button id="under-top" style="position:absolute;top:-10px;height:30px">Under the header</button></section>
<section><button id="ripple"><span>Save</span><span class="over" style="inset:0"></span></button></section>
<section><button id="part">Partly covered</button><div class="over" style="left:60px;top:0;width:80px;height:50px"></div></section>
<section><button id="whole">Wholly covered</button><div class="over" style="left:0;top:0;width:220px;height:60px"></div></section>
<section><button id="other-covers">Below another</button><button id="thief" style="position:absolute;left:0;top:0">Thief</button></section>
<div style="position:relative;margin:20px;width:200px"><section id="row" style="margin:0" onclick="if(event.target===this)hit('row')"><span>Row</span><button id="delete" style="position:absolute;left:0;top:0;width:90px;height:60px">Delete</button><button id="delete2" style="position:absolute;right:0;top:0;width:90px;height:60px">Archive</button></section><div class="over" style="left:90px;top:0;width:20px;height:60px"></div></div>
<section><a href="#card" id="stretch" class="over" style="inset:0;width:200px"></a><h3 style="margin:0;width:200px">Card title</h3></section>
<div style="height:900px"></div>
<section style="margin-bottom:0"><button id="low">Behind the bar</button></section>
<div id="bar">cookie bar</div>
<script>window.hits=[];const hit=(w)=>hits.push(w);for(const b of document.querySelectorAll('button'))b.addEventListener('click',()=>hit(b.id));document.getElementById('stretch').addEventListener('click',()=>hit('stretch'));</script>`;
const server = http.createServer((_, res) => { res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); res.end(PAGE); });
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
  const targets = async () => (await cdp('Target.getTargets')).result.targetInfos.filter((t) => t.type === 'page');
  const attach = async (targetId) => (await cdp('Target.attachToTarget', { targetId, flatten: true })).result.sessionId;
  const evaluate = (sessionId) => async (expression) => (await cdp('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true }, sessionId)).result?.result?.value;
  await sleep(700);
  const { targetId } = (await cdp('Target.createTarget', { url: 'chrome-extension://jajjpklmcabeffnboiefoloohcfflmbp/popup.html' })).result;
  const popup = evaluate(await attach(targetId));
  await sleep(900);
  const settings = async (value) => { await popup(`chrome.storage.local.set(${JSON.stringify(value)})`); await sleep(900); };
  await settings({ enabled: true, agreed: 1, sites: [entry], useMyTabs: false });

  const opened = new Set((await targets()).map((t) => t.targetId));
  const id = (await call('tab_open', { url })).text.match(/tab (\d+)/)?.[1];
  const tab = evaluate(await attach((await targets()).find((t) => !opened.has(t.targetId)).targetId));
  const hits = async () => { await sleep(300); return (await tab('hits.splice(0).join()')) ?? ''; };
  for (const [target, lands, what] of [
    ['text=Save', 'ripple', 'a label under a layer of its own button'],
    ['#ripple', 'ripple', 'a button under a layer of its own'],
    ['#part', 'part', 'a button another element covers in the middle only'],
    ['#low', 'low', 'a button at the end of the page, behind a fixed bar at first'],
  ]) {
    const said = await call('tab_click', { tab: id, target });
    const got = await hits();
    check(said.ok && got === lands, `clicks ${what}`, `${said.text} ${got}`);
  }
  const worker = evaluate(await attach((await cdp('Target.getTargets')).result.targetInfos.find((t) => t.type === 'service_worker' && t.url.includes('jajjpklmcabeffnboiefoloohcfflmbp')).targetId));
  await worker("{globalThis.shots=0;const send=chrome.debugger.sendCommand.bind(chrome.debugger);chrome.debugger.sendCommand=(t,m,p)=>{if(m==='Page.captureScreenshot')globalThis.shots++;return send(t,m,p)}}");
  const shots = [];
  for (let i = 0; i < 5; i++) {
    await worker('shots=0');
    const said = await call('tab_click', { tab: id, target: '#ripple' });
    shots.push(said.ok ? await worker('shots') : said.text);
  }
  check((await tab('document.visibilityState')) === 'visible' && shots.sort()[2] === 1, 'a click on a page in view takes the one screenshot every input takes, and none for aiming', `${shots}`);
  await hits();
  for (const [target, what] of [
    ['#whole', 'a button wholly covered'],
    ['#other-covers', 'a button with another button over it'],
    ['text=Card title', 'a title under a link laid over the card'],
    ['#under-top', 'a button under a fixed header that no scrolling frees'],
    ['#row', 'a row whose free spots are its own other buttons'],
  ]) {
    const said = await call('tab_click', { tab: id, target });
    const got = await hits();
    check(!said.ok && said.text.includes('covered by another element') && got === '', `still refuses ${what}`, `${said.text} ${got}`);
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
