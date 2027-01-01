import { execFile, execFileSync, spawn } from 'node:child_process';
import { chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';

const repo = process.cwd();
const bwork = process.env.BWORK ?? path.join(repo, 'build/bwork');
const chrome = readFileSync(path.join(process.env.BWORK_BROWSERS ?? path.join(os.homedir(), '.cache/bwork/browsers'), 'chromium.path'), 'utf8').trim();
const work = mkdtempSync('/tmp/bwork-protocol.');
const sleep = (ms) => new Promise((ok) => setTimeout(ok, ms));
let failures = 0;
const check = (ok, what, detail = '') => { if (!ok) failures++; console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}${ok ? '' : '  ' + String(detail).replace(/\s+/g, ' ').slice(0, 400)}`); };

const site = http.createServer((_, res) => {
  res.writeHead(200, { 'content-type': 'text/html' });
  res.end(`<title>mine</title><button onclick="this.textContent='pressed'">Mine</button>`);
});
await new Promise((ok) => site.listen(0, '127.0.0.1', ok));
const entry = `127.0.0.1:${site.address().port}`;
const url = `http://${entry}/`;

let made = 0;
const variant = (edits, manifest = {}) => {
  const dir = path.join(work, `extension-${++made}`);
  cpSync(process.env.EXTENSION ?? path.join(repo, 'extension'), dir, { recursive: true });
  let source = readFileSync(path.join(dir, 'background.js'), 'utf8');
  for (const [from, to] of edits) {
    if (!source.includes(from)) throw new Error(`background.js has no ${from}`);
    source = source.replace(from, to);
  }
  writeFileSync(path.join(dir, 'background.js'), source);
  const file = path.join(dir, 'manifest.json');
  writeFileSync(file, JSON.stringify({ ...JSON.parse(readFileSync(file, 'utf8')), ...manifest }));
  return dir;
};
const DEAF_TO_OWN = ['own: !!args?.own', 'own: false'];
const NO_NUMBER = [', protocol: PROTOCOL, store: STORE', ''];
const numbered = (n, oldest = n) => [['const PROTOCOL = 1;', `const PROTOCOL = ${n};`], ['const OLDEST = 1;', `const OLDEST = ${oldest};`]];

const browsers = new Set();
process.on('exit', () => { for (const b of browsers) b.kill('SIGKILL'); });
for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(signal, () => process.exit(1));

async function session(extension, host) {
  const home = path.join(work, `s${++made}`);
  const profile = path.join(home, 'profile');
  const socket = path.join(home, 'bridge.sock');
  const env = { ...process.env, BWORK_BRIDGE: socket };
  mkdirSync(path.join(profile, 'Default'), { recursive: true });
  execFileSync(bwork, ['bridge', 'install', '--profile', profile], { env });
  if (host) {
    const dir = path.join(profile, 'NativeMessagingHosts');
    const file = path.join(dir, readdirSync(dir)[0]);
    const script = path.join(home, 'host');
    writeFileSync(script, `#!${process.execPath}\n${host(home)}`);
    chmodSync(script, 0o755);
    writeFileSync(file, JSON.stringify({ ...JSON.parse(readFileSync(file, 'utf8')), path: script }));
  }
  const browser = spawn(chrome, ['--headless=new', `--user-data-dir=${profile}`, `--load-extension=${extension}`, `--disable-extensions-except=${extension}`, '--remote-debugging-port=0', '--no-first-run', '--use-mock-keychain', '--password-store=basic', 'about:blank'], { env, stdio: 'ignore' });
  browsers.add(browser);
  const portFile = path.join(profile, 'DevToolsActivePort');
  while (!existsSync(portFile) || readFileSync(portFile, 'utf8').split('\n').length < 2) await sleep(20);
  const [port, at] = readFileSync(portFile, 'utf8').split('\n');
  const ws = new WebSocket(`ws://127.0.0.1:${port}${at}`);
  await new Promise((ok) => ws.addEventListener('open', ok));
  let next = 0;
  const waiting = new Map();
  ws.addEventListener('message', (m) => { const d = JSON.parse(m.data); waiting.get(d.id)?.(d); });
  const cdp = (method, params = {}, sessionId) => Promise.race([new Promise((ok) => { waiting.set(++next, ok); ws.send(JSON.stringify({ id: next, method, params, sessionId })); }), sleep(8000).then(() => ({}))]);
  const attach = async (targetId) => {
    const { sessionId } = (await cdp('Target.attachToTarget', { targetId, flatten: true })).result;
    return async (expression) => (await cdp('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true }, sessionId)).result?.result?.value;
  };
  const page = async (address) => attach((await cdp('Target.createTarget', { url: address })).result.targetId);
  await sleep(700);
  const popup = await page('chrome-extension://jajjpklmcabeffnboiefoloohcfflmbp/popup.html');
  const settings = async (value) => { await popup(`chrome.storage.local.set(${JSON.stringify(value)})`); await sleep(1500); };
  await sleep(700);
  await settings({ enabled: true, agreed: 1, sites: [entry], useMyTabs: true });
  const call = (tool, args = {}) => new Promise((ok) => execFile(bwork, ['bridge', tool, ...Object.entries(args).map(([k, v]) => `${k}=${v}`)], { env, timeout: 25000 }, (e, out, err) => ok({ ok: !e, text: out + err })));
  const raw = (request) => new Promise((ok) => {
    const to = net.connect(socket, () => to.write(`${JSON.stringify(request)}\n`));
    let said = '';
    to.on('data', (d) => { said += d; if (said.includes('\n')) { to.destroy(); ok(JSON.parse(said)); } });
    to.on('error', (e) => ok({ error: e.message }));
  });
  const mcp = spawn(bwork, ['mcp', '--browser', 'real', '--small'], { env, stdio: ['pipe', 'pipe', 'inherit'] });
  let heard = '';
  mcp.stdout.on('data', (d) => { heard += d; });
  let asked = 0;
  const small = async (name, args = {}) => {
    const id = ++asked;
    mcp.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id, method: 'tools/call', params: { name, arguments: args } })}\n`);
    for (let i = 0; i < 600; i++) {
      const found = heard.split('\n').filter((l) => l.endsWith('}')).map((l) => JSON.parse(l)).find((x) => x.id === id);
      if (found) return { ok: !found.result.isError, text: found.result.content[0].text };
      await sleep(50);
    }
    return { ok: false, text: 'no answer' };
  };
  const tabs = async () => JSON.parse(await popup('chrome.tabs.query({}).then((all) => JSON.stringify(all.map(({ id, url }) => ({ id, url }))))')).filter((t) => t.url === url);
  const labels = async () => {
    const pages = (await cdp('Target.getTargets')).result.targetInfos.filter((t) => t.type === 'page' && t.url === url);
    return Promise.all(pages.map(async (t) => (await attach(t.targetId))(`document.querySelector('button').textContent`)));
  };
  const close = async () => {
    mcp.stdin.end();
    ws.close();
    browser.kill();
    await new Promise((ok) => (browser.exitCode === null && browser.signalCode === null ? browser.once('exit', ok) : ok()));
    browsers.delete(browser);
  };
  return { home, socket, popup, page, call, raw, small, tabs, labels, close, height: () => popup('document.body.getBoundingClientRect().height'), state: () => popup(`['state', 'notice-title', 'notice-words'].map((id) => document.getElementById(id).textContent).join(' | ')`), badge: () => popup(`chrome.action.getBadgeText({})`) };
}

async function takenOver(s) {
  const before = (await s.tabs()).map((t) => t.id);
  await s.small('goto', { url });
  const tab = (await s.tabs()).find((t) => !before.includes(t.id));
  if (!tab) return { said: 'no tab was opened', labels: [] };
  await s.popup(`chrome.runtime.sendMessage({ takeOver: ${tab.id} })`);
  await sleep(700);
  const said = await s.small('click', { ref: 'text=Mine' });
  await sleep(300);
  return { said: said.text, labels: await s.labels() };
}

const FAKE_HOST = (greeting) => (home) => `const fs = require('fs');
const send = (m) => { const b = Buffer.from(JSON.stringify(m)); const n = Buffer.alloc(4); n.writeUInt32LE(b.length); process.stdout.write(Buffer.concat([n, b])); };
${greeting}
setTimeout(() => send({ id: 7, tool: 'tab_open', args: { url: ${JSON.stringify(url)} } }), 300);
let kept = Buffer.alloc(0);
process.stdin.on('data', (d) => { kept = Buffer.concat([kept, d]); while (kept.length >= 4 && kept.length >= 4 + kept.readUInt32LE(0)) { const n = kept.readUInt32LE(0); fs.appendFileSync(${JSON.stringify(path.join(home, 'heard'))}, kept.subarray(4, 4 + n) + '\\n'); kept = kept.subarray(4 + n); } });
process.stdin.on('end', () => process.exit(0));`;

const heardBy = async (s) => {
  const file = path.join(s.home, 'heard');
  let heard = [];
  for (let i = 0; i < 200 && !heard.some((m) => m.id === 7); i++) {
    await sleep(50);
    if (existsSync(file)) heard = readFileSync(file, 'utf8').split('\n').slice(0, -1).map((l) => JSON.parse(l));
  }
  return heard;
};

const scenes = {
  async same() {
    const s = await session(variant([]));
    check((await s.call('tab_open', { url })).ok && (await s.state()).startsWith('ON Connected'), 'the same number on both sides works', await s.state());
    const over = await takenOver(s);
    check(over.said.includes("not one of the agent's tabs") && over.labels.every((l) => l === 'Mine'), 'small mode leaves a tab taken over alone', JSON.stringify(over));
    const old = await s.raw({ id: 5, tool: 'tab_open', args: { url } });
    check(old.id === 5 && old.error?.includes('restart the agent') && (await s.tabs()).length === 2, 'a caller with no number is refused', JSON.stringify(old));
    const newer = await s.raw({ id: 6, protocol: 2, tool: 'tab_open', args: { url } });
    check(newer.error?.includes('switch the bridge off and on') && (await s.tabs()).length === 2, 'a caller newer than the running host is refused', JSON.stringify(newer));
    return s;
  },
  async unheeded() {
    const s = await session(variant([DEAF_TO_OWN]));
    const over = await takenOver(s);
    check(over.labels.includes('pressed'), 'control: let through, an extension that ignores "own" clicks in a tab taken over', JSON.stringify(over));
    return s;
  },
  async unnumbered() {
    const s = await session(variant([DEAF_TO_OWN, NO_NUMBER]));
    await s.page(url);
    await sleep(500);
    const [mine] = await s.tabs();
    const small = await s.small('goto', { url });
    const click = await s.call('tab_click', { tab: mine.id, target: 'text=Mine' });
    for (const [what, said] of [['small mode', small], ['a click in the person\'s own tab', click]]) check(!said.ok && said.text.includes('the Chrome extension is too old for this bwork, so nothing was done: reload it at chrome://extensions'), `an extension with no number: ${what} is refused with the fix`, said.text);
    check((await s.tabs()).length === 1 && (await s.labels()).join() === 'Mine', 'and nothing reached the browser', JSON.stringify(await s.labels()));
    return s;
  },
  async older() {
    const s = await session(variant(numbered(0), { update_url: 'https://clients2.google.com/service/update2/crx' }));
    const said = await s.call('tab_open', { url });
    check(!said.ok && said.text.includes('Chrome updates it by itself') && said.text.includes('press Update') && (await s.tabs()).length === 0, 'an older store copy is refused and told how Chrome updates it', said.text);
    check((await s.state()).includes('too old for bwork. Chrome updates it by itself') && (await s.badge()) === '!' && (await s.height()) <= 600, 'and its popup and badge say so, without scrolling', `${await s.state()} ${await s.badge()} ${await s.height()}`);
    return s;
  },
  async newer() {
    const s = await session(variant(numbered(2, 1)));
    check((await s.call('tab_open', { url })).ok && (await s.state()).startsWith('ON Connected'), 'a newer extension that still knows this number works', await s.state());
    return s;
  },
  async dropped() {
    const s = await session(variant(numbered(2, 2)));
    const said = await s.call('tab_open', { url });
    check(!said.ok && said.text.includes('bwork is too old for this extension. Update bwork') && (await s.tabs()).length === 0, 'a newer extension that dropped this number refuses, with the fix', said.text);
    return s;
  },
  async silenthost() {
    const s = await session(variant([]), FAKE_HOST(''));
    await sleep(500);
    const heard = await heardBy(s);
    const reply = heard.find((m) => m.id === 7);
    check(reply?.error?.includes('Update bwork') && (await s.tabs()).length === 0, 'a host that never says it has the bridge is refused as one with no number', JSON.stringify(heard));
    check((await s.state()).startsWith('ON Not connected | Waiting for bwork'), 'and the popup still says it is waiting', await s.state());
    return s;
  },
  async oldhost() {
    const s = await session(variant([]), FAKE_HOST("send({ bridge: 'yours', host: '0.0.1', previous: '' });"));
    await sleep(500);
    const heard = await heardBy(s);
    const reply = heard.find((m) => m.id === 7);
    check(reply?.error?.includes('Update bwork') && (await s.tabs()).length === 0, 'a host with no number is refused by the extension', JSON.stringify(heard));
    check((await s.state()).includes('bwork is too old for this extension') && (await s.badge()) === '!' && (await s.height()) <= 600, 'and the popup and badge say so, without scrolling', `${await s.state()} ${await s.badge()} ${await s.height()}`);
    const lines = [];
    const old = net.createServer((c) => c.on('data', (d) => { for (const l of d.toString().trim().split('\n')) { const m = JSON.parse(l); lines.push(m.tool); c.write(`${JSON.stringify({ id: m.id, v: '0.0.1', error: `unknown tool ${m.tool}` })}\n`); } }));
    await new Promise((ok) => old.listen(s.socket, ok));
    const said = await s.call('tab_open', { url });
    old.close();
    check(!said.ok && said.text.includes('switch the bridge off and on') && lines.join() === 'bwork_protocol', 'a host with no number still running is never sent the call', `${said.text} ${lines}`);
    return s;
  },
};

try {
  for (const [name, scene] of Object.entries(scenes)) {
    if (process.env.ONLY && !process.env.ONLY.split(',').includes(name)) continue;
    await (await scene()).close();
  }
} finally {
  site.close();
  for (const b of browsers) b.kill('SIGKILL');
  await sleep(300);
  rmSync(work, { recursive: true, force: true, maxRetries: 10 });
}
console.log(failures ? `${failures} FAILED` : 'all passed');
process.exit(failures ? 1 : 0);
