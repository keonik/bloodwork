import { execFile, execFileSync, spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync } from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';

const repo = process.cwd();
const bwork = process.env.BWORK ?? path.join(repo, 'build/bwork');
const chrome = readFileSync(path.join(process.env.BWORK_BROWSERS ?? path.join(os.homedir(), '.cache/bwork/browsers'), 'chromium.path'), 'utf8').trim();
const work = realpathSync(mkdtempSync('/tmp/bwork-icon.'));
const profile = path.join(work, 'profile');
const env = { ...process.env, BWORK_BRIDGE: path.join(work, 'bridge.sock') };
const sleep = (ms) => new Promise((ok) => setTimeout(ok, ms));
let failures = 0;
const check = (ok, what, detail = '') => { if (!ok) failures++; console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}${ok ? '' : '  ' + String(detail).replace(/\s+/g, ' ').slice(0, 300)}`); };
const call = (tool, args = {}) => new Promise((ok) => execFile(bwork, ['bridge', tool, ...Object.entries(args).map(([k, v]) => `${k}=${typeof v === 'string' ? v : JSON.stringify(v)}`)], { env, timeout: 70000 }, (e, out, err) => ok({ ok: !e, text: out + err })));

const server = http.createServer((_, res) => { res.writeHead(200, { 'content-type': 'text/html' }); res.end('<title>page</title>page'); });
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
  await sleep(700);
  const { targetId } = (await cdp('Target.createTarget', { url: 'chrome-extension://jajjpklmcabeffnboiefoloohcfflmbp/popup.html' })).result;
  const evaluate = async (id, expression) => (await cdp('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true }, (await cdp('Target.attachToTarget', { targetId: id, flatten: true })).result.sessionId)).result?.result?.value;
  const popup = (expression) => evaluate(targetId, expression);
  const targets = async () => (await cdp('Target.getTargets', { filter: [{ type: 'page' }, { type: 'service_worker' }] })).result.targetInfos;
  const worker = async () => (await targets()).find((t) => t.type === 'service_worker' && t.url.includes('jajjpklmcabeffnboiefoloohcfflmbp'))?.targetId;
  const inWorker = async (expression) => evaluate(await worker(), expression);
  await sleep(900);

  const listen = () => inWorker('{const set=chrome.action.setIcon.bind(chrome.action);chrome.action.setIcon=(d)=>{globalThis.drawn=d.imageData;return set(d)}};0');
  const DRAWN = `(async()=>{const drawn=globalThis.drawn;globalThis.drawn=null;if(!drawn)return 'nothing was drawn';
const out=[shown,await chrome.action.getBadgeText({})];
for(const size of [16,32]){const unit=size/16,got=drawn[size],plain=await face('off',size);const at=(x,y)=>[...got.data.slice((Math.floor(y*unit)*size+Math.floor(x*unit))*4,(Math.floor(y*unit)*size+Math.floor(x*unit))*4+4)].join();
let same=true;for(let i=Math.ceil(6*unit)*size*4;i<got.data.length;i++)if(got.data[i]!==plain.data[i])same=false;
let rest=true;for(let i=0;i<got.data.length;i++)if(got.data[i]!==plain.data[i])rest=false;
const middle=at(13.5,2.5),rim=at(11.7,2.5);out.push(rest?'plain':same?(middle.endsWith(',0')||+middle.split(',')[3]<128?'ring ':'dot ')+(+rim.split(',')[1]>+rim.split(',')[0]?'green':'orange'):'the face is covered')}
return out.join('|')})()`;
  const looks = async (wanted, what) => {
    let got = '';
    for (let i = 0; i < 40 && got !== wanted; i++) { await sleep(150); const now = await inWorker(DRAWN); if (now !== 'nothing was drawn') got = now; }
    check(got === wanted, what, `${got} instead of ${wanted}`);
  };
  const OFF = 'off||plain|plain';
  const IDLE = 'idle||ring green|ring green';
  const DRIVING = 'driving||dot green|dot green';
  const OWN = 'own||dot orange|dot orange';
  const TROUBLE = 'trouble|!|plain|plain';
  const put = (value) => popup(`chrome.storage.local.set(${JSON.stringify(value)})`);
  const state = () => popup(`document.getElementById('state').textContent`);
  const open = async () => (await call('tab_open', { url })).text.match(/tab (\d+)/)?.[1];
  const cancel = () => inWorker(`(async()=>{for(const t of await chrome.debugger.getTargets())if(t.attached&&t.tabId){await chrome.debugger.detach({tabId:t.tabId}).catch(()=>{});chrome.debugger.onDetach.dispatch({tabId:t.tabId},'canceled_by_user')}})()`);
  const hostKilled = () => { for (const l of execFileSync('/bin/ps', ['-ax', '-o', 'pid=,ppid=,comm='], { encoding: 'utf8' }).split('\n')) { const [pid, ppid, ...comm] = l.trim().split(/\s+/); if (Number(ppid) === browser.pid && comm.join(' ').endsWith('bwork')) process.kill(Number(pid), 'SIGKILL'); } };
  const again = () => popup(`chrome.runtime.sendMessage('reconnect')`);

  await listen();
  await put({ enabled: true, agreed: 1, sites: [entry], useMyTabs: false });
  await looks(IDLE, 'switched on: a green ring');
  const tab = await open();
  await looks(DRIVING, 'a tab opened: a green dot');
  await sleep(900);
  check((await state()) === 'ON Driving a tab', 'and the popup says a tab is driven', await state());
  check((await inWorker('chrome.action.getTitle({})')) === 'Bloodwork bridge: on, driving a tab', 'and so does the text on hover over the icon', await inWorker('chrome.action.getTitle({})'));
  await put({ useMyTabs: true });
  await looks(OWN, 'own tabs opened to the agent: an orange dot');
  await put({ useMyTabs: false });
  await looks(DRIVING, 'closed to it again: back to the green dot');
  await call('tab_close', { tab });
  await looks(IDLE, 'the last tab closed: back to the ring');
  check((await inWorker('chrome.action.getTitle({})')) === 'Bloodwork bridge: on', 'and the hover text no longer says a tab is driven', await inWorker('chrome.action.getTitle({})'));
  await put({ enabled: false });
  await looks(OFF, 'switched off: no dot');
  await put({ enabled: true });
  await looks(IDLE, 'and on again: the ring');

  await open();
  await looks(DRIVING, 'driving again');
  hostKilled();
  await looks(TROUBLE, 'bwork gone: the ! badge and no dot');
  await again();
  await looks(DRIVING, 'bwork back: the ! clears to the green dot');
  await put({ useMyTabs: true });
  await looks(OWN, 'own tabs opened');
  hostKilled();
  await looks(TROUBLE, 'bwork gone with own tabs open: the ! badge');
  await again();
  await looks(OWN, 'bwork back: the ! clears to the orange dot');
  await put({ useMyTabs: false });
  await looks(DRIVING, 'and to the green dot');

  await cancel();
  await looks(OFF, 'Cancel, sent as Chrome sends it: no dot');
  await put({ enabled: true });
  await looks(IDLE, 'on again after Cancel: the ring, since no tab is the agent\'s');

  const restart = async () => {
    const old = await worker();
    await cdp('Target.closeTarget', { targetId: old });
    await sleep(1500);
    await popup(`chrome.runtime.sendMessage('status')`);
    for (let i = 0; i < 40 && (!(await worker()) || (await worker()) === old || !(await inWorker('shown'))); i++) await sleep(150);
    return inWorker('shown');
  };
  const settled = async (wanted, what) => { let got = ''; for (let i = 0; i < 40 && got !== wanted; i++) { got = await inWorker('shown'); await sleep(150); } check(got === wanted, what, got); };
  await inWorker('globalThis.before=1');
  await restart();
  check((await inWorker('typeof before')) === 'undefined', 'the service worker was restarted');
  await settled('idle', 'a restarted worker draws the ring itself');
  await open();
  await settled('driving', 'and the green dot for a new tab');
  await restart();
  await settled('driving', 'a worker restarted while driving draws the green dot again');
  await listen();
  await put({ enabled: false });
  await looks(OFF, 'and switching off after that clears it');
  await restart();
  await settled('off', 'a worker restarted while off draws no dot');
} finally {
  ws?.close();
  browser.kill();
  await new Promise((ok) => (browser.exitCode === null ? browser.once('exit', ok) : ok()));
  server.close();
  rmSync(work, { recursive: true, force: true, maxRetries: 10 });
}
console.log(failures ? `${failures} FAILED` : 'all passed');
process.exit(failures ? 1 : 0);
