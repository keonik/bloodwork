import { execFile, execFileSync, spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';

const repo = process.cwd();
const bwork = process.env.BWORK ?? path.join(repo, 'build/bwork');
const chrome = readFileSync(path.join(process.env.BWORK_BROWSERS ?? path.join(os.homedir(), '.cache/bwork/browsers'), 'chromium.path'), 'utf8').trim();
const work = mkdtempSync('/tmp/bwork-steps.');
const profile = path.join(work, 'profile');
const env = { ...process.env, BWORK_BRIDGE: path.join(work, 'bridge.sock') };
const sleep = (ms) => new Promise((ok) => setTimeout(ok, ms));
let failures = 0;
const check = (ok, what, detail = '') => { if (!ok) failures++; console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}${ok ? '' : '  ' + String(detail).replace(/\s+/g, ' ').slice(0, 300)}`); };
const call = (tool, args = {}) => new Promise((ok) => execFile(bwork, ['bridge', tool, ...Object.entries(args).map(([k, v]) => `${k}=${typeof v === 'string' ? v : JSON.stringify(v)}`)], { env, timeout: 70000 }, (e, out, err) => ok({ ok: !e, text: out + err })));

const unlisted = [];
const away = http.createServer((req, res) => { unlisted.push(req.url); res.end('away'); });
await new Promise((ok) => away.listen(0, '127.0.0.1', ok));
const elsewhere = `http://127.0.0.1:${away.address().port}/`;

const sent = [];
const hidden = (q, names) => names.map((n) => `<input type="hidden" name="${n}" value="${(q.get(n) ?? '').replace(/"/g, '&quot;')}">`).join('');
const PAGES = {
  '/': () => `<title>step 1</title><form action="/plan"><input id="name" name="name" placeholder="Name"><input id="email" name="email" placeholder="Email"><button>Next</button></form>
<a href="${elsewhere}">Leave</a><button type="button" id="ask" onclick="alert('sure?')">Ask</button>`,
  '/plan': (q) => `<title>step 2</title><form action="/review">${hidden(q, ['name', 'email'])}<select id="plan" name="plan"><option value="free">Free</option><option value="pro">Pro</option></select><label><input type="checkbox" id="terms" name="terms"> I accept</label><button>Next</button></form>`,
  '/review': (q) => `<title>step 3</title><form action="/done">${hidden(q, ['name', 'email', 'plan', 'terms'])}<p>Check it over</p><button>Submit</button></form>`,
  '/done': (q) => { sent.push(Object.fromEntries(q)); return '<title>done</title><p id="done">Thank you</p>'; },
  '/alerts': (q) => { sent.push(Object.fromEntries(q)); return '<title>alerts</title><script>alert("thanks")</script>'; },
  '/busy': (q) => { sent.push(Object.fromEntries(q)); return '<title>busy</title><script>for(;;){}</script>'; },
  '/to': (q) => `<title>to</title><form action="/${q.get('then')}"><input type="hidden" name="once" value="1"><button>Send it</button></form>`,
};
const server = http.createServer((req, res) => { const u = new URL(req.url, 'http://x'); res.writeHead(200, { 'content-type': 'text/html' }); res.end(PAGES[u.pathname]?.(u.searchParams) ?? ''); });
await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
const entry = `127.0.0.1:${server.address().port}`;
const url = `http://${entry}/`;

const FORM = [
  { do: 'type', target: '#name', text: 'Ada Lovelace' },
  { do: 'type', target: '#email', text: 'ada@example.com' },
  { do: 'click', target: 'text=Next' },
  { do: 'select', target: '#plan', value: 'pro' },
  { do: 'click', target: '#terms' },
  { do: 'click', target: 'text=Next' },
  { do: 'click', target: 'text=Submit' },
  { do: 'wait', target: '#done' },
];
const FILLED = JSON.stringify({ name: 'Ada Lovelace', email: 'ada@example.com', plan: 'pro', terms: 'on' });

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

  const openTab = async () => {
    const before = new Set((await targets()).map((t) => t.targetId));
    const number = (await call('tab_open', { url })).text.match(/tab (\d+)/)?.[1];
    return [number, (await targets()).find((t) => !before.has(t.targetId))?.targetId];
  };
  let [id, page] = await openTab();
  const steps = (list, tab = id) => call('tab_steps', { tab, steps: list });
  const home = () => call('tab_goto', { tab: id, url });
  const name = async () => (await call('tab_snapshot', { tab: id })).text;
  const typed = { do: 'type', target: '#name', text: 'Grace' };

  const done = await steps(FORM);
  check(done.ok && done.text.includes('8 steps done') && done.text.includes('title "done"') && JSON.stringify(sent.splice(0)[0]) === FILLED, 'a form over three pages, filled and sent in one call', done.text);

  await home();
  const missing = await steps([typed, { do: 'click', target: 'text=Next' }, { do: 'click', target: '#nothing' }, { do: 'click', target: 'text=Submit' }]);
  check(!missing.ok && missing.text.includes('step 3 of 4 (click) failed, 2 done before it') && sent.length === 0 && (await call('tabs_list')).text.includes('/plan?'), 'it stops at the first step that fails and says which', missing.text);

  for (const [list, what] of [
    [[typed, { do: 'close' }], 'an action it does not have'],
    [[typed, { do: 'screenshot' }], 'a tool that is not an action'],
    [[typed, null], 'a step that is nothing'],
    [Array(21).fill(typed), 'more than twenty steps'],
    ['not a list', 'something that is no list'],
    [[], 'an empty list'],
  ]) {
    await home();
    const said = await steps(list);
    check(!said.ok && said.text.includes('nothing was done') && !(await name()).includes('Grace'), `refuses ${what} before doing anything`, said.text);
  }

  await home();
  const left = await steps([{ do: 'click', target: 'text=Leave' }, typed]);
  check(!left.ok && left.text.includes('step 1 of 2 (click) was done, then failed') && left.text.includes('not on the allow list') && unlisted.length === 0, 'a step that would leave for an unlisted site stops it, and nothing is sent there', `${left.text} ${unlisted}`);
  await home();
  const gone = await steps([typed, { do: 'goto', url: elsewhere }, typed]);
  check(!gone.ok && gone.text.includes('step 2 of 3 (goto) failed, 1 done before it') && unlisted.length === 0, 'so does a goto off the list', gone.text);

  for (const [what, act, part] of [
    ['the bridge is switched off', () => popup(`chrome.storage.local.set({enabled:false})`), /switched off|went away/],
    ['the site is taken off the list', () => popup(`chrome.storage.local.set({sites:[]})`), /not on the allow list/],
  ]) {
    await home();
    const running = steps([typed, { do: 'wait', target: '#never' }, { do: 'click', target: 'text=Next' }]);
    await sleep(1500);
    await act();
    const said = await running;
    check(!said.ok && said.text.includes('step 2 of 3 (wait) failed') && said.text.match(part), `mid-call, ${what}: it stops at that step`, said.text);
    await settings({ enabled: false });
    await settings({ enabled: true, agreed: 1, sites: [entry] });
    await sleep(5000);
    const still = (await targets()).find((t) => t.targetId === page);
    check(still?.url === url, `and the later click never happens (${what})`, JSON.stringify(still));
    await cdp('Target.closeTarget', { targetId: page });
    [id, page] = await openTab();
  }

  await home();
  await settings({ useMyTabs: true });
  const before = new Set((await targets()).map((t) => t.targetId));
  await cdp('Target.createTarget', { url });
  await sleep(700);
  const yours = (await targets()).find((t) => !before.has(t.targetId));
  let yoursId;
  for (let i = 0; i < 20 && !yoursId; i++) {
    await sleep(500);
    yoursId = (await call('tabs_list')).text.split('\n').find((l) => l.includes('\tyours\t') && l.includes(url))?.split('\t')[0];
  }
  await settings({ useMyTabs: false });
  const theirs = await steps([typed], yoursId);
  check(!!yoursId && !theirs.ok && theirs.text.includes('not one of the agent\'s tabs') && (await evaluate(await attach(yours.targetId))('document.getElementById("name").value')) === '', 'your own tab is as closed to it as to any tool', theirs.text);
  await cdp('Target.closeTarget', { targetId: yours.targetId });

  const mcp = spawn(bwork, ['mcp', '--browser', 'real'], { env, stdio: ['pipe', 'pipe', 'inherit'] });
  let heard = '';
  mcp.stdout.on('data', (d) => { heard += d; });
  const ask = async (n, method, params) => {
    mcp.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id: n, method, params })}\n`);
    for (let i = 0; i < 600; i++) {
      const found = heard.split('\n').filter((l) => l.endsWith('}')).map((l) => JSON.parse(l)).find((x) => x.id === n);
      if (found) return found.result;
      await sleep(50);
    }
  };
  await ask(1, 'initialize', { protocolVersion: '2025-03-26', capabilities: {}, clientInfo: { name: 'steps-test', version: '1' } });
  const { tools } = await ask(2, 'tools/list', {});
  check(tools.find((t) => t.name === 'tab_steps')?.inputSchema.properties.steps.type === 'array', 'the tool list says steps is a list', JSON.stringify(tools.map((t) => t.name)));
  await home();
  const viaMcp = await ask(3, 'tools/call', { name: 'tab_steps', arguments: { tab: id, steps: FORM } });
  check(viaMcp.content[0].text.includes('8 steps done') && JSON.stringify(sent.splice(0)[0]) === FILLED, 'and takes one as a list over MCP', viaMcp.content[0].text);
  mcp.stdin.end();

  const SINGLE = { type: 'tab_type', click: 'tab_click', select: 'tab_select', wait: 'tab_wait' };
  const measure = async (run) => {
    const times = [];
    let chars = 0;
    let calls = 0;
    for (let i = 0; i < 5; i++) {
      await home();
      const from = performance.now();
      const answers = await run();
      times.push(performance.now() - from);
      if (answers.some((a) => !a.ok) || JSON.stringify(sent.splice(0)[0]) !== FILLED) throw new Error(answers.map((a) => a.text).join(' '));
      calls = answers.length;
      chars = answers.reduce((n, a) => n + a.text.length, 0);
    }
    return { calls, chars, ms: Math.round(times.sort((a, b) => a - b)[2]) };
  };
  const single = await measure(async () => { const out = []; for (const { do: what, ...args } of FORM) out.push(await call(SINGLE[what], { tab: id, ...args })); return out; });
  const joined = await measure(async () => [await steps(FORM)]);
  console.log(`one at a time: ${single.calls} calls, ${single.ms} ms, ${single.chars} characters back`);
  console.log(`tab_steps:     ${joined.calls} call, ${joined.ms} ms, ${joined.chars} characters back`);
  for (const [then, what] of [['alerts', 'raises an alert'], ['busy', 'never answers']]) {
    const open = new Set((await targets()).map((t) => t.targetId));
    const one = (await call('tab_open', { url: `${url}to?then=${then}` })).text.match(/tab (\d+)/)?.[1];
    const made = (await targets()).find((t) => !open.has(t.targetId));
    sent.length = 0;
    const said = await steps([{ do: 'wait', target: 'text=Send it' }, { do: 'click', target: 'text=Send it' }], one);
    await sleep(500);
    check(!said.ok && said.text.includes('all 2 steps were done') && !/failed, \d done before/.test(said.text) && sent.length === 1, `the last click submits and the next page ${what}: it arrives once and the answer says all steps were done`, `${said.text} ${sent.length}`);
    await cdp('Target.closeTarget', { targetId: made.targetId });
  }
  sent.length = 0;

} finally {
  ws?.close();
  browser.kill();
  await new Promise((ok) => (browser.exitCode === null ? browser.once('exit', ok) : ok()));
  server.close();
  away.close();
  rmSync(work, { recursive: true, force: true, maxRetries: 10 });
}
console.log(failures ? `${failures} FAILED` : 'all passed');
process.exit(failures ? 1 : 0);
