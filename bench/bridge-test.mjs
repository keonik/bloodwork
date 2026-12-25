// End to end: the extension, the native host and the agent tools, in a throwaway profile of a
// downloaded Chromium (branded Chrome no longer loads unpacked extensions from the command line).
// Needs `blood build`, `build/bwork install chromium`, and Node 22+. Run from the repo root.
import { execFileSync, spawn } from 'node:child_process';
import { mkdtempSync, readFileSync, existsSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const repo = process.cwd();
const bwork = path.join(repo, 'build/bwork');
const browsers = process.env.BWORK_BROWSERS ?? path.join(os.homedir(), '.cache/bwork/browsers');
const chrome = readFileSync(path.join(browsers, 'chromium.path'), 'utf8').trim();
const work = mkdtempSync('/tmp/bwork-ext.');
const profile = path.join(work, 'profile');
const env = { ...process.env, BWORK_BRIDGE: path.join(work, 'bridge.sock') };
const sleep = (ms) => new Promise((ok) => setTimeout(ok, ms));
let failures = 0;
const check = (ok, what, detail = '') => { if (!ok) failures++; console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}${ok ? '' : '  ' + detail}`); };
const call = (tool, args = {}, out) => {
  try {
    return { ok: true, text: execFileSync(bwork, ['bridge', tool, ...Object.entries(args).map(([k, v]) => `${k}=${v}`), ...(out ? ['-o', out] : [])], { env, stdio: 'pipe' }).toString() };
  } catch (e) {
    return { ok: false, text: e.stderr.toString() };
  }
};
const says = (r, ok, part, what) => check(r.ok === ok && r.text.includes(part), what, r.text.trim().slice(0, 300));

const server = spawn('node', ['examples/serve.mjs', '0'], { stdio: ['ignore', 'pipe', 'inherit'] });
const port = Number(await new Promise((ok) => server.stdout.once('data', ok)));
const base = `http://127.0.0.1:${port}`;
execFileSync(bwork, ['bridge', 'install', '--profile', profile], { env });
const browser = spawn(chrome, ['--headless=new', `--user-data-dir=${profile}`, `--load-extension=${repo}/extension`, `--disable-extensions-except=${repo}/extension`, '--remote-debugging-port=0', '--no-first-run', '--use-mock-keychain', '--password-store=basic', 'about:blank'], { env, stdio: 'ignore' });
try {
  const portFile = path.join(profile, 'DevToolsActivePort');
  while (!existsSync(portFile) || readFileSync(portFile, 'utf8').split('\n').length < 2) await sleep(20);
  const [dport, dpath] = readFileSync(portFile, 'utf8').split('\n');
  const ws = new WebSocket(`ws://127.0.0.1:${dport}${dpath}`);
  await new Promise((ok) => ws.addEventListener('open', ok));
  let next = 0;
  const waiting = new Map();
  ws.addEventListener('message', (m) => { const d = JSON.parse(m.data); waiting.get(d.id)?.(d); });
  const cdp = (method, params = {}, sessionId) => new Promise((ok) => { waiting.set(++next, ok); ws.send(JSON.stringify({ id: next, method, params, sessionId })); });
  const open = async (url) => {
    const { result } = await cdp('Target.createTarget', { url });
    const s = (await cdp('Target.attachToTarget', { targetId: result.targetId, flatten: true })).result.sessionId;
    await sleep(400);
    return async (expression) => (await cdp('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true }, s)).result.result.value;
  };
  await sleep(500);
  says(call('tabs_list'), false, 'no browser is connected', 'off until switched on');

  const popup = await open('chrome-extension://jajjpklmcabeffnboiefoloohcfflmbp/popup.html');
  const save = async (enabled, sites, mine) => {
    await popup(`document.getElementById('enabled').checked=${enabled};document.getElementById('useMyTabs').checked=${mine};document.getElementById('sites').value=${JSON.stringify(sites)};document.getElementById('save').click()`);
    await sleep(600);
  };
  await save(true, `127.0.0.1:${port}`, false);
  check((await popup(`document.getElementById('status').textContent`)).includes('Connected'), 'popup reports connected', await popup(`document.getElementById('status').textContent`));
  says(call('tabs_list'), true, 'no tabs', 'starts with no tabs of its own');

  const opened = call('tab_open', { url: `${base}/login` });
  says(opened, true, 'Log in', 'opens an allowed site in its own window');
  const tab = opened.text.match(/tab (\d+)/)?.[1];
  says(call('tab_snapshot', { tab }), true, 'textbox "User"', 'accessibility tree with refs');
  says(call('tab_type', { tab, target: '#user', text: 'ada' }), true, 'typed', 'types');
  says(call('tab_type', { tab, target: '#pass', text: 'hunter2' }), true, 'typed', 'types a password');
  says(call('tab_click', { tab, target: 'text=Log in' }), true, 'clicked', 'clicks a button by text');
  says(call('tab_read', { tab }), true, 'Hello ada', 'reads the page after login');

  says(call('tab_open', { url: `http://localhost:${port}/login` }), false, 'not on the allow list', 'refuses a site not on the list');
  says(call('tab_goto', { tab, url: `http://localhost:${port}/login` }), false, 'not on the allow list', 'refuses navigating there');
  says(call('tab_goto', { tab, url: `${base}/away` }), false, 'not on the allow list', 'reports a redirect off the list');
  says(call('tab_read', { tab }), false, 'not on the allow list', 'will not read where it was redirected');
  says(call('tab_click', { tab, target: 'button' }), false, 'not on the allow list', 'refuses that tab entirely');

  const s = call('tab_open', { url: `${base}/search` }).text.match(/tab (\d+)/)?.[1];
  call('tab_type', { tab: s, target: '#q', text: 'red' });
  says(call('tab_select', { tab: s, target: '#max', value: 'Under 20' }), true, 'selected', 'selects an option');
  says(call('tab_press', { tab: s, key: 'Enter' }), true, 'pressed', 'presses Enter');
  says(call('tab_wait', { tab: s, target: 'text=Red ledger' }), true, 'found', 'waits for an element');
  says(call('tab_read', { tab: s }), true, '2 results', 'reads the search results');
  says(call('tab_scroll', { tab: s, dy: 200 }), true, 'scrolled', 'scrolls');
  const png = path.join(repo, 'build/bridge.png');
  const shot = call('tab_screenshot', { tab: s }, png);
  check(shot.ok && readFileSync(png).subarray(1, 4).toString() === 'PNG', 'screenshot', shot.text);

  await open(`${base}/search?q=mine`);
  await open(`http://localhost:${port}/login`);
  const listed = call('tabs_list').text;
  check(!listed.includes('q=mine'), 'the person\'s tabs are hidden by default', listed);
  await save(true, `127.0.0.1:${port}`, true);
  const all = call('tabs_list').text;
  check(all.includes('q=mine') && all.includes('yours'), 'their tabs on allowed sites show once permitted', all);
  check(!all.includes(`localhost:${port}`), 'their tabs on other sites never show', all);

  const times = {};
  for (const [name, args] of [['tab_read', { tab: s }], ['tab_snapshot', { tab: s }], ['tab_click', { tab: s, target: 'h1' }], ['tab_screenshot', { tab: s }]]) {
    const xs = [];
    for (let i = 0; i < 20; i++) { const t = performance.now(); call(name, args, name === 'tab_screenshot' ? png : undefined); xs.push(performance.now() - t); }
    times[name] = xs.sort((a, b) => a - b)[10].toFixed(1) + ' ms';
  }
  console.log('median of 20, one bwork process each:', JSON.stringify(times));

  says(call('tab_close', { tab: s }), true, 'closed', 'closes its own tab');
  await save(false, `127.0.0.1:${port}`, true);
  says(call('tabs_list'), false, '', 'switching it off cuts the agent off');
} finally {
  browser.kill();
  server.kill();
  await sleep(500);
  rmSync(work, { recursive: true, force: true, maxRetries: 10 });
}
console.log(failures ? `${failures} failed` : 'all passed');
process.exit(failures ? 1 : 0);
