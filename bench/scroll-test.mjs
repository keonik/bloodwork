import { execFile, execFileSync, spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';

const repo = process.cwd();
const dense = process.argv[2] === 'dense';
const bwork = process.env.BWORK ?? path.join(repo, 'build/bwork');
const chrome = readFileSync(path.join(process.env.BWORK_BROWSERS ?? path.join(os.homedir(), '.cache/bwork/browsers'), 'chromium.path'), 'utf8').trim();
const work = mkdtempSync('/tmp/bwork-scroll.');
const profile = path.join(work, 'profile');
const env = { ...process.env, BWORK_BRIDGE: path.join(work, 'bridge.sock') };
const sleep = (ms) => new Promise((ok) => setTimeout(ok, ms));
let failures = 0;
const check = (ok, what, detail = '') => { if (!ok) failures++; console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}${ok ? '' : '  ' + String(detail).replace(/\s+/g, ' ').slice(0, 300)}`); };
const call = (tool, args = {}) => new Promise((ok) => execFile(bwork, ['bridge', tool, ...Object.entries(args).map(([k, v]) => `${k}=${typeof v === 'string' ? v : JSON.stringify(v)}`)], { env, timeout: 70000 }, (e, out, err) => ok({ ok: !e, text: out + err })));

const PAGE = (q) => {
  const [x, y] = { none: [0, 0], small: [0, 160], long: [900, 2600] }[q.get('at') ?? 'none'];
  return `<!doctype html><title>scroll</title><style>body{margin:0;${x||y?'width:3000px;height:4000px':'overflow:hidden'}}button{position:absolute;left:${x||y?x+300:20}px;top:${x||y?y+250:10}px;width:160px;height:50px}</style>
<button>Press</button>
<script>window.hit=0;addEventListener('load',()=>scrollTo(${x},${y}));
const b=document.querySelector('button');b.addEventListener('click',()=>hit++);
</script>`;
};
const server = http.createServer((req, res) => { res.writeHead(200, { 'content-type': 'text/html' }); res.end(PAGE(new URL(req.url, 'http://x').searchParams)); });
await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
const entry = `127.0.0.1:${server.address().port}`;
const url = `http://${entry}/`;

execFileSync(bwork, ['bridge', 'install', '--profile', profile], { env });
mkdirSync(path.join(profile, 'Default'), { recursive: true });
const browser = spawn(chrome, ['--headless=new', ...(dense ? ['--force-device-scale-factor=2'] : []), `--user-data-dir=${profile}`, `--load-extension=${repo}/extension`, `--disable-extensions-except=${repo}/extension`, '--remote-debugging-port=0', '--no-first-run', '--use-mock-keychain', '--password-store=basic', 'about:blank'], { env, stdio: 'ignore' });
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

  const id = (await call('tab_open', { url: `${url}?at=none` })).text.match(/tab (\d+)/)?.[1];
  for (const zoom of [1, 1.5]) {
    for (const at of ['none', 'small', 'long']) {
      await call('tab_goto', { tab: id, url: `${url}?at=${at}` });
      await popup(`chrome.tabs.setZoom(${id}, ${zoom})`);
      await sleep(500);
      const tab = evaluate(await attach((await targets()).find((t) => t.url.includes(`at=${at}`)).targetId));
      const said = await call('tab_click', { tab: id, target: 'button' });
      await sleep(600);
      const [hit, sx, sy, dpr] = JSON.parse(await tab('JSON.stringify([hit,scrollX,scrollY,devicePixelRatio])'));
      check(said.ok && hit === 1, `scale ${dense ? 2 : 1}, zoom ${zoom}, scroll ${at} (${Math.round(sx)},${Math.round(sy)}, dpr ${dpr}): a button is clicked`, `${said.text} hit ${hit}`);
    }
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
