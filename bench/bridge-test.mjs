// End to end: the extension, the native host and the agent tools, in a throwaway profile of a
// downloaded Chromium (branded Chrome no longer loads unpacked extensions from the command line).
// Needs `blood build`, `build/bwork install chromium`, and Node 22+. Run from the repo root.
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, existsSync, rmSync } from 'node:fs';
import { createServer } from 'node:net';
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

// Through the MCP server, as an agent sees it: every line it writes has to parse.
const mcp = (flags, name, args) => {
  const asked = [
    { id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18' } },
    { id: 2, method: 'tools/list' },
    { id: 3, method: 'tools/call', params: { name, arguments: args } },
  ].map((m) => JSON.stringify({ jsonrpc: '2.0', ...m }) + '\n').join('');
  const said = spawnSync(bwork, ['mcp', ...flags], { env, input: asked, encoding: 'utf8', timeout: 60000 }).stdout ?? '';
  const replies = {};
  let broken = '';
  for (const line of said.split('\n').filter(Boolean)) {
    try { const d = JSON.parse(line); replies[d.id] = d.result; } catch (e) { broken = `${e.message}: ${line.slice(0, 120)}`; }
  }
  return { replies, broken };
};
const speaks = (flags, count, name, args, part, what) => {
  const { replies, broken } = mcp(flags, name, args);
  const tools = replies[2]?.tools ?? [];
  check(replies[1]?.serverInfo, `mcp ${what}: initialize`, broken);
  check(tools.length === count && tools.every((t) => t.name && t.inputSchema), `mcp ${what}: tools/list is JSON with ${count} tools`, broken || `${tools.length} tools`);
  check(!replies[3]?.isError && replies[3]?.content?.[0]?.text?.includes(part), `mcp ${what}: a ${name} call`, JSON.stringify(replies[3] ?? broken).slice(0, 300));
};

const server = spawn('node', ['examples/serve.mjs', '0'], { stdio: ['ignore', 'pipe', 'inherit'] });
const port = Number(await new Promise((ok) => server.stdout.once('data', ok)));
const base = `http://127.0.0.1:${port}`;
execFileSync(bwork, ['bridge', 'install', '--profile', profile], { env });
const portFile = path.join(profile, 'DevToolsActivePort');
let browser, cdp;

async function launch() {
  rmSync(portFile, { force: true });
  browser = spawn(chrome, ['--headless=new', `--user-data-dir=${profile}`, `--load-extension=${repo}/extension`, `--disable-extensions-except=${repo}/extension`, '--remote-debugging-port=0', '--no-first-run', '--use-mock-keychain', '--password-store=basic', 'about:blank'], { env, stdio: 'ignore' });
  while (!existsSync(portFile) || readFileSync(portFile, 'utf8').split('\n').length < 2) await sleep(20);
  const [dport, dpath] = readFileSync(portFile, 'utf8').split('\n');
  const ws = new WebSocket(`ws://127.0.0.1:${dport}${dpath}`);
  await new Promise((ok) => ws.addEventListener('open', ok));
  let next = 0;
  const waiting = new Map();
  ws.addEventListener('message', (m) => { const d = JSON.parse(m.data); waiting.get(d.id)?.(d); });
  cdp = (method, params = {}, sessionId) => new Promise((ok) => { waiting.set(++next, ok); ws.send(JSON.stringify({ id: next, method, params, sessionId })); });
}

// The native hosts this browser started: its own children, never anything found by name alone.
const hosts = () => execFileSync('ps', ['-axo', 'pid=,ppid=,command='], { encoding: 'utf8' }).split('\n')
  .map((l) => l.trim().match(/^(\d+)\s+(\d+)\s+(.*)$/)).filter(Boolean)
  .filter(([, , ppid, command]) => Number(ppid) === browser.pid && command.includes('chrome-extension://'))
  .map(([, pid]) => Number(pid));
const alive = (pid) => { try { process.kill(pid, 0); return true; } catch { return false; } };
const until = async (test, ms = 5000) => {
  const end = Date.now() + ms;
  while (!(await test())) { if (Date.now() > end) return false; await sleep(50); }
  return true;
};
const exitsWith = async (how, stop) => {
  const mine = hosts();
  check(mine.length === 1, `${how}: one native host is running first`, `${mine.length}`);
  await stop();
  check(await until(() => !mine.some(alive)), `${how}: the native host exits`, `still running: ${mine.filter(alive)}`);
  for (const pid of mine.filter(alive)) process.kill(pid, 'SIGKILL');
};

await launch();
try {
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

  // An entry without a port is the default one, and one without a scheme is https, except on this machine.
  const source = readFileSync(path.join(repo, 'extension/background.js'), 'utf8');
  const allowed = new Function(`${source.match(/^function allowed[\s\S]*?^}/m)[0]}; return allowed;`)();
  for (const [entry, url, want] of [
    ['example.com', 'http://example.com/', false], ['example.com', 'https://example.com/', true], ['example.com', 'https://a.example.com/', true],
    ['example.com', 'http://example.com:8080/', false], ['example.com', 'https://a.example.com:8443/', false], ['example.com', 'http://example.com:443/', false],
    ['127.0.0.1', 'http://127.0.0.1:9000/', false], ['localhost', 'http://localhost:3000/', false], ['localhost', 'http://localhost/', true],
    ['127.0.0.1:8765', 'http://127.0.0.1:8765/', true], ['127.0.0.1:8765', 'http://127.0.0.1:8766/', false], ['127.0.0.1:8765', 'http://127.0.0.1/', false],
    ['example.com:443', 'https://example.com/', true], ['example.com:443', 'http://example.com/', false], ['example.com:80', 'http://example.com/', false], ['http://example.com:80', 'http://example.com/', true],
    ['http://intranet.example', 'http://intranet.example/', true], ['http://intranet.example', 'https://intranet.example/', true], ['http://intranet.example', 'http://a.intranet.example/', true],
    ['http://intranet.example', 'http://intranet.example:8080/', false], ['http://intranet.example:8080', 'http://intranet.example:8080/', true], ['intranet.example:8080', 'http://intranet.example:8080/', false],
    ['intranet.example:8443', 'https://intranet.example:8443/', true], ['localhost', 'http://app.localhost/', false], ['localhost:3000', 'http://localhost:3000/', true],
    ['[::1]', 'http://[::1]/', true], ['[::1]', 'http://[::1]:3000/', false], ['[::1]:3000', 'http://[::1]:3000/', true],
  ]) check(allowed(url, [entry]) === want, `"${entry}" ${want ? 'allows' : 'refuses'} ${url}`);
  const elsewhere = `127.0.0.1:${port} is not on the allow list`;
  await save(true, '127.0.0.1', false);
  says(call('tab_open', { url: `${base}/login` }), false, elsewhere, 'a host without a port does not open another port, and the refusal says which');
  says(call('tab_read', { tab: s }), false, elsewhere, 'nor read a tab on one');
  check((await popup(`document.body.textContent`)).includes('write http://'), 'the popup says how to list a plain-http site');
  await save(true, 'HTTP://Intranet.Example/some/page https://secure.example/ plain.example', false);
  check((await popup(`document.getElementById('sites').value`)) === 'http://intranet.example\nsecure.example\nplain.example', 'the popup keeps http:// and drops the rest', await popup(`document.getElementById('sites').value`));
  for (const [url, entry] of [['http://plain.example/', 'http://plain.example'], ['http://other.example:8080/x', 'http://other.example:8080'], ['https://other.example/', 'other.example'], ['https://other.example:8443/', 'other.example:8443']]) {
    says(call('tab_open', { url }), false, `bwork:\x1b[0m ${entry} is not on the allow list`, `refusing ${url} says to add ${entry}`);
  }
  // A list saved by an earlier version: the same strings, read by the new rule.
  await popup(`chrome.storage.local.set({ sites: ['127.0.0.1', 'localhost:${port}'] })`);
  const reopened = await open('chrome-extension://jajjpklmcabeffnboiefoloohcfflmbp/popup.html');
  check((await reopened(`document.getElementById('sites').value`)) === `127.0.0.1\nlocalhost:${port}`, 'a saved list still loads');
  says(call('tab_open', { url: `http://localhost:${port}/login` }), true, 'Log in', 'its entry with a port still opens');
  // A listed site that does not answer: said as that, not as the browser's error page being unlisted.
  const closed = await new Promise((ok) => { const probe = createServer().listen(0, '127.0.0.1', () => { const { port: free } = probe.address(); probe.close(() => ok(free)); }); });
  await save(true, `127.0.0.1:${closed}`, false);
  const dead = call('tab_open', { url: `http://127.0.0.1:${closed}/` });
  says(dead, true, 'did not load', 'a listed site that is down still gives a tab');
  says(call('tab_read', { tab: dead.text.match(/tab (\d+)/)?.[1] }), false, 'did not load', 'and reading it says why not');
  call('tab_close', { tab: dead.text.match(/tab (\d+)/)?.[1] });
  await save(true, `127.0.0.1:${port}`, true);
  says(call('tab_read', { tab: s }), true, '', 'writing the port allows it again');

  speaks(['--browser', 'real'], 13, 'tabs_list', {}, 'agent', '--browser real');
  speaks(['--browser', 'headless'], 17, 'browser_goto', { url: `${base}/login` }, 'ok', 'default');
  speaks(['--browser', 'chromium', '--small'], 6, 'goto', { url: `${base}/login` }, 'login', '--small');

  for (const bad of ['textbox "User"', 'ref=nope', 'ref=999999']) {
    const r = call('tab_click', { tab: s, target: bad });
    const lines = r.text.trim().split('\n');
    check(!r.ok && lines.length === 1 && lines[0].length < 200 && ['CSS', 'text=', 'ref=N'].every((w) => lines[0].includes(w)), `a bad target (${bad}) gets one line saying what is accepted`, r.text.trim().slice(0, 300));
  }

  // The border, watched from outside the bridge: no tool call after the navigation.
  const tabAt = async (url) => {
    let found;
    await until(async () => (found = (await cdp('Target.getTargets')).result.targetInfos.find((t) => t.type === 'page' && t.url === url)));
    const sessionId = (await cdp('Target.attachToTarget', { targetId: found.targetId, flatten: true })).result.sessionId;
    const run = async (expression) => (await cdp('Runtime.evaluate', { expression, returnByValue: true }, sessionId)).result?.result?.value;
    return {
      run,
      sessionId,
      go: async (to) => {
        await cdp('Page.navigate', { url: to }, sessionId);
        await until(async () => (await run(`location.href === ${JSON.stringify(to)} && document.readyState === 'complete'`)) === true);
      },
      marked: () => run(`!!document.getElementById('__bwork')`),
    };
  };
  const driven = call('tab_open', { url: `${base}/login?border` }).text.match(/tab (\d+)/)?.[1];
  const page = await tabAt(`${base}/login?border`);
  check(await page.marked(), 'a driven page has the border');
  call('tab_type', { tab: driven, target: '#user', text: 'ada' });
  call('tab_type', { tab: driven, target: '#pass', text: 'hunter2' });
  call('tab_click', { tab: driven, target: 'text=Log in' });
  check(await until(page.marked, 3000), 'the border is back after a click loads a new page');
  await page.go(`${base}/next.html`);
  check(await until(page.marked, 3000), 'the border comes back on load, with no tool call');
  await page.go(`http://localhost:${port}/login`);
  await sleep(1000);
  check(!(await page.marked()), 'no border on a page that is off the list');
  await page.go(`${base}/search`);
  check(await until(page.marked, 3000), 'the border returns on the next allowed page');
  // A frame of the page's own site: nothing targets it, by selector or by a ref that reaches inside.
  await page.go(`${base}/search?framed`);
  await page.run(`document.body.innerHTML = '<iframe id="frame" srcdoc="<select id=pick><option>a</option><option>b</option></select>"></iframe>'`);
  await sleep(300);
  const inside = (node) => (node.attributes?.includes('pick') ? node : [...(node.children ?? []), ...(node.contentDocument ? [node.contentDocument] : [])].map(inside).find(Boolean));
  const ref = `ref=${inside((await cdp('DOM.getDocument', { depth: -1, pierce: true }, page.sessionId)).result.root).backendNodeId}`;
  for (const target of ['#frame', ref]) {
    for (const [tool, args] of [['tab_select', { value: 'b' }], ['tab_wait', {}]]) {
      says(call(tool, { tab: driven, target, ...args }), false, 'frames are not driven', `${tool} ${target === ref ? 'by a ref inside a frame' : 'on a frame'} is refused`);
    }
  }
  check((await page.run(`document.getElementById('frame').contentDocument.getElementById('pick').value`)) === 'a', 'the select in the frame is untouched');

  await save(true, '127.0.0.1', false);
  await page.go(`${base}/next.html`);
  await sleep(1000);
  check(!(await page.marked()), 'no border on a port that was not written');
  await save(true, `127.0.0.1:${port}`, false);
  await page.go(`${base}/search`);

  // Leaving the list by input: the call that did it says so, and tells nothing about where it got to.
  for (const [what, act] of [['click', () => call('tab_click', { tab: driven, target: 'text=Courier' })], ['key press', () => call('tab_press', { tab: driven, key: 'Enter' })]]) {
    await page.go(`${base}/search?${what.replace(' ', '')}`);
    await page.run(`document.body.innerHTML = '<a href="/away">Courier</a>'; document.querySelector('a').focus()`);
    const r = act();
    check(!r.ok && r.text.includes('localhost') && r.text.includes('not on the allow list') && !/Log in|\/login|Password/.test(r.text), `a ${what} that leaves the list is refused by that call, without the title or text`, r.text.trim().slice(0, 300));
  }
  await page.go(`${base}/search`);

  says(call('tab_close', { tab: s }), true, 'closed', 'closes its own tab');
  await save(false, `127.0.0.1:${port}`, true);
  says(call('tabs_list'), false, '', 'switching it off cuts the agent off');
  await page.go(`${base}/next.html`);
  await sleep(1000);
  check(!(await page.marked()), 'no border once the bridge is switched off');

  await save(true, `127.0.0.1:${port}`, false);
  await exitsWith('normal quit', () => cdp('Browser.close'));
  await until(() => browser.exitCode !== null || browser.signalCode !== null);
  await launch();
  await until(() => call('tabs_list').ok, 10000);
  says(call('tabs_list'), true, '', 'the bridge reconnects in a restarted browser');
  await exitsWith('killed browser', () => browser.kill('SIGKILL'));
} finally {
  browser.kill();
  server.kill();
  await sleep(500);
  rmSync(work, { recursive: true, force: true, maxRetries: 10 });
}
console.log(failures ? `${failures} failed` : 'all passed');
process.exit(failures ? 1 : 0);
