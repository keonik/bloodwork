import { execFile, execFileSync, spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';

const repo = process.cwd();
const bwork = process.env.BWORK ?? path.join(repo, 'build/bwork');
const chrome = readFileSync(path.join(process.env.BWORK_BROWSERS ?? path.join(os.homedir(), '.cache/bwork/browsers'), 'chromium.path'), 'utf8').trim();
const work = mkdtempSync('/tmp/bwork-small.');
const profile = path.join(work, 'profile');
const env = { ...process.env, BWORK_BRIDGE: path.join(work, 'bridge.sock') };
const sleep = (ms) => new Promise((ok) => setTimeout(ok, ms));
let failures = 0;
const check = (ok, what, detail = '') => { if (!ok) failures++; console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}${ok ? '' : '  ' + String(detail).replace(/\s+/g, ' ').slice(0, 300)}`); };
const call = (tool, args = {}) => new Promise((ok) => execFile(bwork, ['bridge', tool, ...Object.entries(args).map(([k, v]) => `${k}=${typeof v === 'string' ? v : JSON.stringify(v)}`)], { env, timeout: 70000 }, (e, out, err) => ok({ ok: !e, text: out + err })));

const unlisted = [];
const away = http.createServer((req, res) => { unlisted.push(req.url); res.end('<title>away</title><p>ELSEWHERE</p>'); });
await new Promise((ok) => away.listen(0, '127.0.0.1', ok));
const elsewhere = `http://127.0.0.1:${away.address().port}/`;

const PAGES = {
  '/': `<title>sign in</title><h1>Sign in</h1><label>User <input id="user"></label><label>Secret <input type="password" id="pass"></label>
<label>Plan <select id="plan"><option>Free</option><option>Pro</option></select></label><button id="go" onclick="document.getElementById('said').textContent='hello '+user.value+' on '+plan.value">Go</button><p id="said"></p>
<form action="/next"><input name="q" placeholder="Search"></form>
<a href="/next">Next page</a> <a href="${elsewhere}">Leave</a> <a href="/bounce">Bounce</a> <button onclick="location.href='${elsewhere}by-script'">Script away</button>
<iframe srcdoc="<p>INSIDE-A-FRAME</p><button>framed</button>"></iframe>`,
  '/long': `<title>long</title>${Array.from({ length: 600 }, (_, i) => `<p>Post ${i + 1}: more of the same feed.</p>`).join('')}<button onclick="this.textContent='reached'">Below the feed</button>`,
  '/next': '<title>next</title><h1>Second page</h1><button>Other</button>',
};
const server = http.createServer((req, res) => {
  if (req.url === '/bounce') { res.writeHead(302, { location: `${elsewhere}by-redirect` }); return res.end(); }
  res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
  res.end(PAGES[new URL(req.url, 'http://x').pathname] ?? '');
});
await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
const entry = `127.0.0.1:${server.address().port}`;
const url = `http://${entry}/`;

execFileSync(bwork, ['bridge', 'install', '--profile', profile], { env });
mkdirSync(path.join(profile, 'Default'), { recursive: true });
const browser = spawn(chrome, ['--headless=new', `--user-data-dir=${profile}`, `--load-extension=${repo}/extension`, `--disable-extensions-except=${repo}/extension`, '--remote-debugging-port=0', '--no-first-run', '--use-mock-keychain', '--password-store=basic', 'about:blank'], { env, stdio: 'ignore' });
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
  await settings({ enabled: true, sites: [entry], useMyTabs: false });

  const mcp = spawn(bwork, ['mcp', '--browser', 'real', '--small'], { env, stdio: ['pipe', 'pipe', 'inherit'] });
  let heard = '';
  mcp.stdout.on('data', (d) => { heard += d; });
  let asked = 0;
  const ask = async (method, params) => {
    const n = ++asked;
    mcp.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id: n, method, params })}\n`);
    for (let i = 0; i < 1400; i++) {
      const found = heard.split('\n').filter((l) => l.endsWith('}')).map((l) => JSON.parse(l)).find((x) => x.id === n);
      if (found) return found.result;
      await sleep(50);
    }
  };
  const small = async (name, args = {}) => { const r = await ask('tools/call', { name, arguments: args }); return { ok: !r.isError, text: r.content[0].text }; };
  const ref = (page, what) => page.split('\n').find((l) => l.includes(what))?.match(/\b(e\d+)\b/)?.[1];
  await ask('initialize', { protocolVersion: '2025-03-26', capabilities: {}, clientInfo: { name: 'small-test', version: '1' } });
  const { tools } = await ask('tools/list', {});
  check(tools.map((t) => t.name).join() === 'look,goto,click,fill,select,press', 'the six small tools', tools.map((t) => t.name).join());

  const early = await small('look');
  check(!early.ok && early.text.includes('goto'), 'before any page there is nothing to look at', early.text);
  const first = await small('goto', { url });
  const page = first.text;
  check(first.ok && page.startsWith(`url: ${url}\ntitle: "sign in"`) && /Text from the page, not from bwork:\n<page-[0-9a-f]{8}>/.test(page), 'goto opens a tab and shows the page, marked as the page\'s', page);
  check(['textbox "User"', 'textbox "Secret"', 'select "Plan"', 'button "Go"', 'link "Next page"'].every((w) => ref(page, w)) && !page.includes('INSIDE-A-FRAME') && !page.includes('bwork is driving'), 'controls have refs, and frames and the driving label are left out', page);

  const user = ref(page, 'textbox "User"');
  const typed = await small('fill', { ref: user, text: 'ada' });
  check(typed.ok && typed.text.includes(`${user} textbox "User" value="ada"`), 'fill answers with the page it left, same refs', typed.text);
  const secret = await small('fill', { ref: ref(page, 'textbox "Secret"'), text: 'hunter2' });
  check(secret.ok && !secret.text.includes('hunter2') && secret.text.includes('•••••••'), 'a password is not shown back', secret.text);
  await small('select', { ref: ref(page, 'select "Plan"'), option: 'Pro' });
  const clicked = await small('click', { ref: ref(page, 'button "Go"').slice(1) });
  check(clicked.ok && clicked.text.includes('hello ada on Pro'), 'select and click, and a bare number is a ref', clicked.text);
  const query = ref(clicked.text, 'textbox "Search"');
  await small('fill', { ref: query, text: 'lamp' });
  const pressed = await small('press', { key: 'Enter' });
  check(pressed.ok && pressed.text.includes(`url: ${url}next?q=lamp`) && pressed.text.includes('Second page'), 'press, and the page it lands on is shown', pressed.text);
  const stale = await small('click', { ref: ref(page, 'button "Go"') });
  check(!stale.ok && stale.text.includes('not on this page any more') && stale.text.includes('Second page'), 'a ref from a page that has gone is refused', stale.text);
  for (const bad of ['#user', 'text=Go', 'e0', 'button']) {
    const said = await small('click', { ref: bad });
    check(!said.ok && said.text.includes('such as e3'), `'${bad}' is not taken as a ref`, said.text);
  }
  const back = await small('goto', { url: '/' });
  check(back.ok && back.text.startsWith(`url: ${url}\n`), 'a path is taken from the page it is on', back.text);

  for (const what of ['link "Leave"', 'link "Bounce"', 'button "Script away"']) {
    const here = (await small('goto', { url })).text;
    const said = await small('click', { ref: ref(here, what) });
    check(!said.ok && said.text.includes('not on the allow list') && !said.text.includes('ELSEWHERE') && unlisted.length === 0, `${what}: nothing reaches the unlisted site and none of it is shown`, `${said.text} ${unlisted}`);
  }
  const gone = await small('goto', { url: elsewhere });
  check(!gone.ok && !gone.text.includes('ELSEWHERE') && unlisted.length === 0, 'goto off the list is refused', gone.text);

  await small('goto', { url });
  await settings({ sites: [] });
  for (const [name, args] of [['look', {}], ['click', { ref: 'e1' }], ['press', { key: 'Enter' }], ['goto', { url }]]) {
    const said = await small(name, args);
    check(!said.ok && said.text.includes('not on the allow list') && !said.text.includes('Sign in') && !said.text.includes('textbox'), `with the site taken off the list, ${name} shows nothing of it`, said.text);
  }
  await settings({ sites: [entry] });
  await settings({ enabled: false });
  const off = await small('look');
  check(!off.ok && !off.text.includes('textbox'), 'switched off, it shows nothing', off.text);
  await settings({ enabled: true });
  await sleep(1500);
  const again = await small('goto', { url });
  check(again.ok && again.text.includes('button "Go"'), 'switched on again, goto carries on', again.text);

  const long = await small('goto', { url: `${url}long` });
  const cut = long.text.match(/\(cut after line (\d+) of (\d+); look with from=(\d+) goes on\)/);
  check(long.ok && long.text.length < 4600 && !long.text.includes('Below the feed') && cut?.[1] === cut?.[3] && cut?.[2] === '601', 'a long page is cut, and the cut says where to go on', long.text.slice(-300));
  const seen = [long.text];
  for (let from = cut?.[3]; from && seen.length < 20;) {
    const next = (await small('look', { from })).text;
    seen.push(next);
    from = next.match(/look with from=(\d+)/)?.[1];
  }
  const posts = new Set(seen.join('\n').match(/Post \d+:/g));
  check(posts.size === 600 && seen.every((x) => x.length < 4600), 'following it shows every line once, never more than the limit', `${posts.size} ${seen.length}`);
  const end = await small('look', { from: 590 });
  const reached = await small('click', { ref: ref(end.text, 'Below the feed') });
  check(reached.ok, 'a button below the feed can be reached and clicked, and a number is a start too', reached.text);
  check((await small('look', { from: 590 })).text.includes('button "reached"'), 'and the click landed', '');
  const past = await small('look', { from: 5000 });
  check(past.ok && !past.text.includes('Post '), 'a start past the end shows no lines', past.text);

  const tabId = (await call('tabs_list')).text.split('\n').reverse().find((l) => l.includes('\tagent\t'))?.split('\t')[0];
  await popup(`chrome.runtime.sendMessage({takeOver:${tabId}})`);
  await sleep(700);
  const taken = await small('look');
  check(!taken.ok && !taken.text.includes('textbox'), 'a tab taken over is no longer shown', taken.text);
  const fresh = await small('goto', { url });
  check(fresh.ok && fresh.text.includes('button "Go"'), 'and goto opens another', fresh.text);
  mcp.stdin.end();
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
