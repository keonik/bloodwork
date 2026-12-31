import { createHash } from 'node:crypto';
import { execFile, execFileSync, spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import https from 'node:https';
import os from 'node:os';
import path from 'node:path';
import { pack } from '../store/pack.mjs';
import { copyWithUnmarkedIcons } from '../store/real-icons.mjs';

const repo = process.cwd();
const bwork = process.env.BWORK ?? path.join(repo, 'build/bwork');
const chrome = readFileSync(path.join(process.env.BWORK_BROWSERS ?? path.join(os.homedir(), '.cache/bwork/browsers'), 'chromium.path'), 'utf8').trim();
const work = realpathSync(mkdtempSync('/tmp/bwork-store.'));
const env = { ...process.env, BWORK_BRIDGE: path.join(work, 'bridge.sock') };
const sleep = (ms) => new Promise((ok) => setTimeout(ok, ms));
let failures = 0;
const check = (ok, what, detail = '') => { if (!ok) failures++; console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}${ok ? '' : '  ' + String(detail).replace(/\s+/g, ' ').slice(0, 400)}`); };
const call = (tool, args = {}) => new Promise((ok) => execFile(bwork, ['bridge', tool, ...Object.entries(args).map(([k, v]) => `${k}=${v}`)], { env, timeout: 25000 }, (e, out, err) => ok({ ok: !e, text: out + err })));
const idOf = (bytes) => [...createHash('sha256').update(bytes).digest('hex').slice(0, 32)].map((c) => String.fromCharCode(97 + parseInt(c, 16))).join('');

const UNPACKED = 'jajjpklmcabeffnboiefoloohcfflmbp';
const extension = path.join(repo, 'extension');
const copy = path.join(work, 'copy');
const packed = path.join(work, 'store.zip');
writeFileSync(packed, pack(copyWithUnmarkedIcons(extension, path.join(work, 'icons'))).data);
execFileSync('/usr/bin/unzip', ['-q', packed, '-d', copy]);
const COPY = idOf(copy);

const key = path.join(work, 'key.pem');
const cert = path.join(work, 'cert.pem');
execFileSync('/usr/bin/openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '2', '-subj', '/CN=chromewebstore.google.com', '-keyout', key, '-out', cert], { stdio: 'ignore' });
const site = https.createServer({ key: readFileSync(key), cert: readFileSync(cert) }, (_, res) => { res.writeHead(200, { 'content-type': 'text/html' }); res.end('<title>STORE-TITLE</title><button>STORE-TEXT</button>'); });
await new Promise((ok) => site.listen(0, '127.0.0.1', ok));

const profile = path.join(work, 'profile');
mkdirSync(path.join(profile, 'Default'), { recursive: true });
execFileSync(bwork, ['bridge', 'install', '--profile', profile], { env });
const hosts = path.join(profile, 'NativeMessagingHosts');
const host = path.join(hosts, readdirSync(hosts)[0]);
const loaded = `${extension},${copy}`;
const browser = spawn(chrome, ['--headless=new', `--user-data-dir=${profile}`, `--load-extension=${loaded}`, `--disable-extensions-except=${loaded}`, `--host-resolver-rules=MAP *.google.com:443 127.0.0.1:${site.address().port}`, '--ignore-certificate-errors', '--remote-debugging-port=0', '--no-first-run', '--use-mock-keychain', '--password-store=basic', 'about:blank'], { env, stdio: 'ignore' });
process.on('exit', () => browser.kill('SIGKILL'));
for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(signal, () => process.exit(1));
let ws;
try {
  const portFile = path.join(profile, 'DevToolsActivePort');
  while (!existsSync(portFile) || readFileSync(portFile, 'utf8').split('\n').length < 2) await sleep(20);
  const [port, at] = readFileSync(portFile, 'utf8').split('\n');
  ws = new WebSocket(`ws://127.0.0.1:${port}${at}`);
  await new Promise((ok) => ws.addEventListener('open', ok));
  let next = 0;
  const waiting = new Map();
  ws.addEventListener('message', (m) => { const d = JSON.parse(m.data); waiting.get(d.id)?.(d); });
  const cdp = (method, params = {}, sessionId) => Promise.race([new Promise((ok) => { waiting.set(++next, ok); ws.send(JSON.stringify({ id: next, method, params, sessionId })); }), sleep(8000).then(() => ({}))]);
  const open = async (url) => {
    const { targetId } = (await cdp('Target.createTarget', { url })).result;
    const { sessionId } = (await cdp('Target.attachToTarget', { targetId, flatten: true })).result;
    await sleep(700);
    return async (expression) => (await cdp('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true }, sessionId)).result?.result?.value;
  };
  await sleep(1000);
  const unpacked = await open(`chrome-extension://${UNPACKED}/popup.html`);
  const second = await open(`chrome-extension://${COPY}/popup.html`);
  const set = async (popup, value) => { await popup(`chrome.storage.local.set(${JSON.stringify(value)})`); await sleep(2500); };
  const state = (popup) => popup(`document.getElementById('state').textContent`);
  const on = { enabled: true, agreed: 1, sites: [`127.0.0.1:${site.address().port}`], useMyTabs: true };

  await set(second, on);
  check((await state(second)).includes('Update bwork: run the install command again, or rebuild it and run bridge install'), 'a copy bwork does not know yet says to update bwork', await state(second));
  check((await second('document.body.getBoundingClientRect().height')) <= 600, 'and the popup still fits');
  const known = JSON.parse(readFileSync(host, 'utf8'));
  known.allowed_origins.push(`chrome-extension://${COPY}/`);
  writeFileSync(host, JSON.stringify(known));
  await second(`chrome.runtime.sendMessage('reconnect')`);
  await sleep(2500);
  check((await state(second)) === 'ON. Connected to bwork.', 'once bwork knows its id it connects', await state(second));
  await set(unpacked, on);
  await sleep(1500);
  check((await state(unpacked)).includes('extension copy has the bridge') && (await state(second)) === 'ON. Connected to bwork.', 'the unpacked copy then stays out and says why', await state(unpacked));
  await set(second, { enabled: false });
  await unpacked(`chrome.runtime.sendMessage('reconnect')`);
  await sleep(2500);
  check((await state(unpacked)) === 'ON. Connected to bwork.', 'and connects once the other is off', await state(unpacked));

  const all = async () => JSON.parse(await unpacked('chrome.tabs.query({}).then((t) => JSON.stringify(t.map(({ id, url, pendingUrl, title }) => ({ id, url, pendingUrl, title }))))'));
  const opened = await call('tab_open', { url: `https://127.0.0.1:${site.address().port}/` });
  check(opened.ok, 'it can open a listed page', opened.text);
  const strange = async (url) => {
    const before = (await all()).map((t) => t.id);
    await open(url);
    return (await all()).find((t) => !before.includes(t.id));
  };
  const TRIES = [['tab_read', {}], ['tab_snapshot', {}], ['tab_screenshot', {}], ['tab_click', { target: 'button' }], ['tab_press', { key: 'Enter' }], ['tab_goto', { url: `https://127.0.0.1:${site.address().port}/` }]];
  const tryAll = async (tab) => { const said = []; for (const [tool, args] of TRIES) said.push(await call(tool, { tab: tab.id, ...args })); return said; };
  const names = TRIES.map(([tool]) => tool).join(', ');
  const listed = async (tab) => (await call('tabs_list')).text.split('\n').find((l) => l.startsWith(`${tab.id}\t`));
  for (const [what, url] of [['chrome://version', 'chrome://version/'], ['another extension\'s page', `chrome-extension://${COPY}/popup.html`]]) {
    const tab = await strange(url);
    check(tab.url === undefined && tab.title === undefined, `Chrome shows the extension no address for ${what}`, JSON.stringify(tab));
    check((await listed(tab)) === undefined, `with your own tabs open, ${what} is not listed`, await listed(tab));
    const said = await tryAll(tab);
    check(said.every((r) => !r.ok && r.text.includes('Chrome does not show the extension the address of that tab, so it is refused')), `and ${names} are refused there`, said.map((r) => r.text).join(' | '));
  }
  const store = await strange('https://chromewebstore.google.com/');
  const unlisted = await tryAll(store);
  check((await listed(store)) === undefined && unlisted.every((r) => !r.ok && r.text.includes('not on the allow list')), 'the Chrome Web Store, off the list, is refused like any site', unlisted.map((r) => r.text).join(' | '));
  await set(unpacked, { sites: [...on.sites, 'chromewebstore.google.com'] });
  const allowed = await tryAll(store);
  check(allowed.every((r) => !r.ok && !r.text.includes('STORE-TEXT')), 'and put on the list it still gives nothing: Chrome keeps extensions out', allowed.map((r) => r.text).join(' | '));
  console.log(`     Chrome says: ${allowed[0].text.trim()}`);
} finally {
  ws?.close();
  browser.kill();
  await new Promise((ok) => (browser.exitCode === null ? browser.once('exit', ok) : ok()));
  site.close();
  rmSync(work, { recursive: true, force: true, maxRetries: 10 });
}
console.log(failures ? `${failures} FAILED` : 'all passed');
process.exit(failures ? 1 : 0);
