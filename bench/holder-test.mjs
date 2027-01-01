import { execFile, execFileSync, spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';

const repo = process.cwd();
const bwork = process.env.BWORK ?? path.join(repo, 'build/bwork');
const chrome = readFileSync(path.join(process.env.BWORK_BROWSERS ?? path.join(os.homedir(), '.cache/bwork/browsers'), 'chromium.path'), 'utf8').trim();
const work = mkdtempSync('/tmp/bwork-holder.');
const env = { ...process.env, BWORK_BRIDGE: path.join(work, 'bridge.sock') };
const sleep = (ms) => new Promise((ok) => setTimeout(ok, ms));
let failures = 0;
const check = (ok, what, detail = '') => { if (!ok) failures++; console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}${ok ? '' : '  ' + String(detail).replace(/\s+/g, ' ').slice(0, 300)}`); };
const call = (tool, args = {}) => new Promise((ok) => execFile(bwork, ['bridge', tool, ...Object.entries(args).map(([k, v]) => `${k}=${v}`)], { env, timeout: 25000 }, (e, out, err) => ok({ ok: !e, text: out + err })));

const site = async () => {
  const server = http.createServer((_, res) => { res.writeHead(200, { 'content-type': 'text/html' }); res.end('<title>page</title><button>b</button>'); });
  await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
  return { server, entry: `127.0.0.1:${server.address().port}`, url: `http://127.0.0.1:${server.address().port}/` };
};
const sites = { first: await site(), second: await site() };
const holds = async (name) => (await call('tab_open', { url: sites[name].url })).ok;

const running = new Set();
let made = 0;
const spawned = new Set();
process.on('exit', () => { for (const browser of spawned) browser.kill('SIGKILL'); });
for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(signal, () => process.exit(1));
const start = async (name) => {
  const profile = path.join(work, `${name}-${++made}`);
  mkdirSync(path.join(profile, 'Default'), { recursive: true });
  execFileSync(bwork, ['bridge', 'install', '--profile', profile], { env });
  const browser = spawn(chrome, ['--headless=new', `--user-data-dir=${profile}`, `--load-extension=${repo}/extension`, `--disable-extensions-except=${repo}/extension`, '--remote-debugging-port=0', '--no-first-run', '--use-mock-keychain', '--password-store=basic', 'about:blank'], { env, stdio: 'ignore' });
  spawned.add(browser);
  const port = path.join(profile, 'DevToolsActivePort');
  while (!existsSync(port) || readFileSync(port, 'utf8').split('\n').length < 2) await sleep(20);
  const [p, d] = readFileSync(port, 'utf8').split('\n');
  const ws = new WebSocket(`ws://127.0.0.1:${p}${d}`);
  await new Promise((ok) => ws.addEventListener('open', ok));
  let next = 0;
  const waiting = new Map();
  ws.addEventListener('message', (m) => { const x = JSON.parse(m.data); waiting.get(x.id)?.(x); });
  const cdp = (method, params = {}, sessionId) => Promise.race([new Promise((ok) => { waiting.set(++next, ok); ws.send(JSON.stringify({ id: next, method, params, sessionId })); }), sleep(5000).then(() => ({}))]);
  await sleep(700);
  const { targetId } = (await cdp('Target.createTarget', { url: 'chrome-extension://jajjpklmcabeffnboiefoloohcfflmbp/popup.html' })).result;
  const session = (await cdp('Target.attachToTarget', { targetId, flatten: true })).result.sessionId;
  await sleep(700);
  const run = async (expression) => (await cdp('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true }, session)).result?.result?.value;
  const gone = () => new Promise((ok) => (browser.exitCode === null && browser.signalCode === null ? browser.once('exit', ok) : ok()));
  const one = {
    pid: browser.pid,
    set: (enabled) => run(`chrome.storage.local.set({enabled:${enabled},agreed:1,sites:['${sites[name].entry}']})`),
    on: async () => { await one.set(true); await one.comes((text) => connected(text) || refused(text)); },
    off: async () => { await one.set(false); await one.comes((text) => text.startsWith('OFF.')); await sleep(1200); },
    comes: async (right, ms = 25000) => { for (const end = Date.now() + ms; Date.now() < end; await sleep(100)) if (right((await one.says()) ?? '')) return; },
    says: () => run(`['state', 'notice-title', 'notice-words'].map((id) => document.getElementById(id).textContent).join(' | ')`),
    host: () => Number(execFileSync('/bin/ps', ['-ax', '-o', 'pid=,ppid=,comm='], { encoding: 'utf8' }).split('\n').map((l) => l.trim().split(/\s+/)).find(([, ppid, ...comm]) => Number(ppid) === browser.pid && comm.join(' ').endsWith('bwork'))?.[0]),
    stop: async (signal) => { running.delete(one); browser.kill(signal); await gone(); await sleep(1200); },
  };
  running.add(one);
  return one;
};
const connected = (text) => /^ON (Connected|Driving)/.test(text);
const refused = (text) => /another browser, profile or extension copy has the bridge/i.test(text);
const stopAll = async () => { for (const b of [...running]) await b.stop(); };

try {
  let a = await start('first');
  let b = await start('second');
  await a.on();
  const mine = (await call('tab_open', { url: sites.first.url })).text.match(/tab (\d+)/)?.[1];
  await b.on();
  check(await holds('first') && !(await holds('second')), 'a second profile switched on does not take the bridge');
  check(connected(await a.says()) && refused(await b.says()), 'and its popup says another has it', `${await a.says()} / ${await b.says()}`);
  await b.off();
  await b.on();
  check(await holds('first') && refused(await b.says()), 'switching it off and on again does not take it either', await b.says());

  await a.off();
  const none = await call('tabs_list');
  check(!none.ok && none.text.includes('no browser is connected') && refused(await b.says()), 'the first switched off: the second does not move in by itself', `${none.text} / ${await b.says()}`);
  await b.off();
  await b.on();
  check(connected(await b.says()), 'switched off and on, it takes the bridge', await b.says());
  const old = await call('tab_snapshot', { tab: mine });
  check(!old.ok && old.text.includes('tab_open first'), 'a tab number from the other profile is refused', old.text);
  const own = (await call('tab_open', { url: sites.second.url })).text.match(/tab (\d+)/)?.[1];
  check(!!own && (await call('tab_snapshot', { tab: own })).ok, 'and after tab_open the new numbers work');
  check(!(await call('tab_snapshot', { tab: mine })).ok, 'while the old one still does not');
  await stopAll();

  for (let round = 1; round <= 3; round++) {
    a = await start('first');
    b = await start('second');
    await Promise.all([a.set(true), b.set(true)]);
    let said, both = false;
    for (const end = Date.now() + 25000; Date.now() < end; await sleep(100)) {
      said = await Promise.all([a.says(), b.says()]);
      both ||= said.filter(connected).length === 2;
      if (said.filter(connected).length === 1 && said.filter(refused).length === 1) break;
    }
    const which = [await holds('first'), await holds('second')];
    check(!both && said.filter(connected).length === 1 && said.filter(refused).length === 1 && which.filter(Boolean).length === 1 && which[said.findIndex(connected)], `both at once, round ${round}: exactly one holds it`, `${said} ${which} both=${both}`);
    await stopAll();
  }

  for (const [how, signal] of [['quits', 'SIGTERM'], ['crashes', 'SIGKILL']]) {
    a = await start('first');
    b = await start('second');
    await a.on();
    await b.on();
    const tab = (await call('tab_open', { url: sites.first.url })).text.match(/tab (\d+)/)?.[1];
    const waiting = call('tab_wait', { tab, target: '#never' });
    await sleep(800);
    await a.stop(signal);
    const cut = await waiting;
    check(!cut.ok && /went away|closed the bridge|no browser is connected/.test(cut.text), `the holder ${how}: a running call ends with an error`, cut.text);
    const after = await call('tabs_list');
    check(!after.ok && after.text.includes('no browser is connected') && refused(await b.says()), `the holder ${how}: the second stays out`, `${after.text} / ${await b.says()}`);
    await b.off();
    await b.on();
    check(connected(await b.says()) && (await holds('second')), `the holder ${how}: nothing is left to block the next`, await b.says());
    await stopAll();
  }

  a = await start('first');
  await a.on();
  for (let i = 0; i < 4; i++) { await a.set(false); await sleep(i * 20); await a.set(true); await sleep(20); }
  await sleep(500);
  await a.comes(connected);
  check(connected(await a.says()) && (await holds('first')), 'switched off and on at once, it keeps its own bridge', await a.says());
  const said = await new Promise((ok) => {
    const client = net.connect(env.BWORK_BRIDGE, () => client.write('{"id":1,"protocol":1,"bridge":"held"}\n'));
    client.once('data', (d) => { client.end(); ok(String(d)); });
    setTimeout(() => { client.end(); ok('no answer'); }, 3000);
  });
  await sleep(1000);
  check(said.includes('unknown tool') && connected(await a.says()) && (await holds('first')), 'a socket client cannot speak for the host', `${said} ${await a.says()}`);
  const host = a.host();
  if (host) process.kill(host, 'SIGKILL');
  await a.comes((text) => !connected(text));
  check(!!host && !connected(await a.says()), 'the host killed: the popup stops saying Connected', `${host} ${await a.says()}`);
  await a.off();
  await a.on();
  check(connected(await a.says()) && (await holds('first')), 'and the next host takes its place', await a.says());
  rmSync(env.BWORK_BRIDGE, { force: true });
  await a.comes((text) => !connected(text));
  check(!connected(await a.says()), 'the socket taken away: the popup stops saying Connected', await a.says());
} finally {
  await stopAll();
  for (const { server } of Object.values(sites)) server.close();
  rmSync(work, { recursive: true, force: true, maxRetries: 10 });
}
console.log(failures ? `${failures} FAILED` : 'all passed');
process.exit(failures ? 1 : 0);
