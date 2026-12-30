import { execFile, execFileSync, spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';

const repo = process.cwd();
const bwork = process.env.BWORK ?? path.join(repo, 'build/bwork');
const chrome = readFileSync(path.join(process.env.BWORK_BROWSERS ?? path.join(os.homedir(), '.cache/bwork/browsers'), 'chromium.path'), 'utf8').trim();
const work = mkdtempSync('/tmp/bwork-tabs.');
const profile = path.join(work, 'profile');
const env = { ...process.env, BWORK_BRIDGE: path.join(work, 'bridge.sock') };
const sleep = (ms) => new Promise((ok) => setTimeout(ok, ms));
let failures = 0;
const check = (ok, what, detail = '') => { if (!ok) failures++; console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}${ok ? '' : '  ' + String(detail).replace(/\s+/g, ' ').slice(0, 300)}`); };
const call = (tool, args = {}) => new Promise((ok) => execFile(bwork, ['bridge', tool, ...Object.entries(args).map(([k, v]) => `${k}=${typeof v === 'string' ? v : JSON.stringify(v)}`)], { env, timeout: 70000 }, (e, out, err) => ok({ ok: !e, text: out + err })));

const server = http.createServer((req, res) => { res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); res.end(`<title>${req.url.slice(1) || 'home'}</title><button onclick="alert(1)">Ask</button>`); });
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
  await popup(`chrome.storage.local.set(${JSON.stringify({ enabled: true, sites: [entry], useMyTabs: false })})`);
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
  check(ninth.includes(`closing tab ${ids.get('t2')}`) && (await here()) === listed('person', ...[1, 3, 4, 5, 6, 7, 8, 9].map((i) => `t${i}`)), 'a ninth closes the one unused longest, not the oldest one just used, and says so', `${ninth} ${await here()}`);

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
} finally {
  ws?.close();
  browser.kill();
  await new Promise((ok) => (browser.exitCode === null ? browser.once('exit', ok) : ok()));
  server.close();
  rmSync(work, { recursive: true, force: true, maxRetries: 10 });
}
console.log(failures ? `${failures} FAILED` : 'all passed');
process.exit(failures ? 1 : 0);
