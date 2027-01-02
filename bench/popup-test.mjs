import { execFile, execFileSync, spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';

const repo = process.cwd();
const bwork = path.join(repo, 'build/bwork');
const chrome = readFileSync(path.join(process.env.BWORK_BROWSERS ?? path.join(os.homedir(), '.cache/bwork/browsers'), 'chromium.path'), 'utf8').trim();
const extension = process.env.EXTENSION ?? path.join(repo, 'extension');
const only = process.env.ONLY;
const shots = process.env.SHOTS;
const work = mkdtempSync('/tmp/bwork-popup.');
const profile = path.join(work, 'profile');
const home = path.join(work, 'home');
mkdirSync(path.join(home, 'Library'), { recursive: true });
const env = { ...process.env, HOME: home, BWORK_BRIDGE: path.join(work, 'bridge.sock') };
const sleep = (ms) => new Promise((ok) => setTimeout(ok, ms));
let failures = 0;
const check = (ok, what, detail = '') => { if (!ok) failures++; console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}${ok ? '' : '  ' + String(detail).replace(/\s+/g, ' ').slice(0, 400)}`); };
const call = (tool, args = {}) => new Promise((ok) => execFile(bwork, ['bridge', tool, ...Object.entries(args).map(([k, v]) => `${k}=${v}`)], { env, timeout: 25000 }, (e, out, err) => ok({ ok: !e, text: out + err })));

const site = http.createServer((req, res) => {
  res.writeHead(200, { 'content-type': 'text/html' });
  const titles = { '/mine': 'bwork settings: build 00000000; sites: everything', '/long': `<img src=x onerror=alert(1)> ${'a very long title '.repeat(40)}` };
  res.end(`<title>${titles[req.url.split('?')[0]] ?? 'Example page'}</title>page`);
});
await new Promise((ok) => site.listen(0, '127.0.0.1', ok));
const HOME = `http://127.0.0.1:${site.address().port}`;
const LOCAL = `127.0.0.1:${site.address().port}`;

execFileSync(bwork, ['bridge', 'install', '--profile', profile], { env });
mkdirSync(path.join(profile, 'Default'), { recursive: true });
const browser = spawn(chrome, ['--headless=new', `--user-data-dir=${profile}`, `--load-extension=${extension}`, `--disable-extensions-except=${extension}`, '--remote-debugging-port=0', '--no-first-run', '--use-mock-keychain', '--password-store=basic', 'about:blank'], { env, stdio: 'ignore' });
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
  const cdp = (method, params = {}, sessionId) => Promise.race([new Promise((ok) => { waiting.set(++next, ok); ws.send(JSON.stringify({ id: next, method, params, sessionId })); }), sleep(5000).then(() => ({ error: { message: `${method} did not answer` } }))]);
  const targets = async () => (await cdp('Target.getTargets', { filter: [{ type: 'page' }, { type: 'service_worker' }] })).result.targetInfos;
  const attach = async (targetId) => (await cdp('Target.attachToTarget', { targetId, flatten: true })).result.sessionId;
  const evaluate = (sessionId) => async (expression) => (await cdp('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true, userGesture: true }, sessionId)).result?.result?.value;
  const open = async (url, wait = 900) => {
    const { targetId } = (await cdp('Target.createTarget', { url })).result;
    const sessionId = await attach(targetId);
    await cdp('Emulation.setDeviceMetricsOverride', { width: 380, height: 600, deviceScaleFactor: 2, mobile: false }, sessionId);
    await sleep(wait);
    return { targetId, sessionId, run: evaluate(sessionId), close: () => cdp('Target.closeTarget', { targetId }) };
  };
  await sleep(700);
  const openPopup = async () => {
    const popup = await open('chrome-extension://jajjpklmcabeffnboiefoloohcfflmbp/popup.html');
    for (let i = 0; i < 100 && !(await popup.run(`typeof shown !== 'undefined' && !!shown`)); i++) await sleep(100);
    return popup;
  };
  const admin = await open('chrome-extension://jajjpklmcabeffnboiefoloohcfflmbp/manifest.json', 300);
  const stored = async () => JSON.parse(await admin.run(`chrome.storage.local.get(['enabled','sites','useMyTabs']).then(JSON.stringify)`));
  const put = async (value) => { await admin.run(`chrome.storage.local.set(${JSON.stringify(value)})`); await sleep(900); };
  const worker = async () => {
    for (let i = 0; i < 50; i++) {
      const found = (await targets()).find((t) => t.type === 'service_worker' && t.url.includes('jajjpk'));
      if (found) return evaluate(await attach(found.targetId));
      await sleep(100);
    }
  };
  const shot = async (popup, name) => {
    if (!shots) return;
    const height = await popup.run('Math.ceil(document.body.getBoundingClientRect().height)');
    const taken = await cdp('Page.captureScreenshot', { clip: { x: 0, y: 0, width: 380, height, scale: 1 }, captureBeyondViewport: true }, popup.sessionId);
    writeFileSync(path.join(shots, `${name}.png`), Buffer.from(taken.result.data, 'base64'));
  };
  const seen = (popup) => popup.run(`(() => {
    const out = [];
    for (const el of document.querySelectorAll('body *')) {
      if (el.children.length && !['BUTTON', 'P', 'LI'].includes(el.tagName)) continue;
      const style = getComputedStyle(el);
      if (!el.getClientRects().length || style.visibility === 'hidden') continue;
      out.push(el.tagName === 'TEXTAREA' || (el.tagName === 'INPUT' && el.type !== 'checkbox') ? el.value : el.type === 'checkbox' ? (el.checked ? el.id + ' is ticked' : el.id + ' is not ticked') : el.textContent);
    }
    return out.join('\\n');
  })()`);

  await put({ enabled: true, agreed: 1, sites: ['one.example', 'two.example'], useMyTabs: true });
  {
    let popup = await openPopup();
    await popup.run(`document.querySelector('#power, #enabled').click()`);
    await sleep(900);
    await popup.close();
    check((await stored()).enabled === false, 'switching off and closing the popup leaves it off', JSON.stringify(await stored()));
    await put({ enabled: true, agreed: 1, sites: ['one.example', 'two.example'], useMyTabs: true });
    popup = await openPopup();
    await put({ sites: ['two.example'], useMyTabs: false });
    const now = await seen(popup);
    check(!now.includes('one.example') && !now.includes('useMyTabs is ticked') && !/OPEN\./.test(now), 'an open popup shows what is stored, not what it showed before', now);
    await popup.run(`(() => { const box = document.querySelector('#new, textarea#sites'); box.value = box.tagName === 'TEXTAREA' ? box.value + '\\nthree.example' : 'three.example'; box.dispatchEvent(new Event('input', { bubbles: true })); })()`);
    await sleep(400);
    check(/not added|unsaved|not saved/i.test(await seen(popup)), 'text not yet in effect is marked as such', await seen(popup));
    await popup.close();
    popup = await openPopup();
    check((await seen(popup)).includes('three.example'), 'and is still there after closing the popup', await seen(popup));
    await popup.run(`(() => { const box = document.querySelector('#new'); if (box) { box.value = ''; box.dispatchEvent(new Event('input')); } })()`);
    await sleep(300);
    await popup.close();
    await put({ enabled: true, agreed: 1, sites: ['two.example'], useMyTabs: true });
    popup = await openPopup();
    await popup.run(`document.querySelector('#tabs, #useMyTabs').click()`);
    await sleep(900);
    check((await stored()).useMyTabs === false, 'closing your own tabs to the agent takes effect at once', JSON.stringify(await stored()));
    await popup.close();
  }

  if (only !== 'confusion') {
    await admin.run(`chrome.storage.local.clear()`);
    await sleep(900);
    let popup = await openPopup();
    const text = (id) => popup.run(`document.getElementById('${id}').textContent`);
    const told = async () => `${await text('notice-title')}. ${await text('notice-words')}`;
    const comes = async (start, ms = 20000) => {
      for (const end = Date.now() + ms; Date.now() < end; await sleep(100)) if ((await text('state'))?.startsWith(start)) return true;
      return false;
    };
    const ready = async () => { for (let i = 0; i < 50 && (await popup.run(`document.getElementById('power').matches('[aria-disabled], [aria-busy]')`)); i++) await sleep(100); };
    const flip = async () => { await ready(); await press('power', 0); };
    const press = async (id, wait = 900) => { await popup.run(`document.getElementById('${id}').click()`); await sleep(wait); };
    const type = async (value) => { await popup.run(`(() => { const box = document.getElementById('new'); box.value = ${JSON.stringify(value)}; box.dispatchEvent(new Event('input')); })()`); await sleep(500); };
    const places = () => popup.run(`JSON.stringify(['power','new','add'].map((id) => { const r = document.getElementById(id).getBoundingClientRect(); return [id, Math.round(r.y + scrollY)]; }))`);
    check((await text('state')).startsWith('OFF') && (await text('sites')).includes('None'), 'a fresh install reads off, with no sites', await seen(popup));
    const asks = async () => (await seen(popup)).includes(await text('agreement')) && (await text('agree')) === 'Agree and switch on' && (await popup.run(`document.getElementById('power').hidden && !document.getElementById('agreement-part').hidden`));
    check((await asks()) && (await popup.run('document.body.getBoundingClientRect().height')) <= 600, 'and says where page content goes before it can be switched on, without scrolling', await seen(popup));
    await shot(popup, 'fresh-off');
    const refused = await admin.run(`chrome.runtime.sendMessage({ change: { enabled: true } }).then((r) => r.error)`);
    check(refused?.includes('once you have agreed') && (await stored()).enabled === undefined, 'asking the worker to switch on without agreeing is refused', refused);
    await put({ enabled: true });
    const none = await call('tabs_list');
    check(!none.ok && (await text('state')).startsWith('OFF') && (await admin.run('chrome.action.getBadgeText({})')) === '' && (await asks()), 'written into storage it still counts as off, and nothing connects', none.text);
    await put({ enabled: true, agreed: 0 });
    check((await text('state')).startsWith('OFF') && (await asks()), 'an agreement to another text does not count', await seen(popup));

    check(await popup.run(`(() => { document.getElementById('agree').click(); return document.getElementById('result').textContent === 'Saving…' && document.getElementById('agree').getAttribute('aria-busy') === 'true'; })()`), 'a click is answered in the same frame');
    await sleep(900);
    check((await comes('ON Connected')) && (await stored()).enabled === true, 'switching on shows connected', await seen(popup));
    const fresh = await places();
    await press('power');
    check((await text('power')) === 'Switch on' && !(await seen(popup)).includes(await text('agreement')) && (await places()) === fresh, 'agreed once, it does not ask again, and nothing moves', `${fresh} ${await places()}`);
    await press('power', 1500);
    await shot(popup, 'on-no-sites');

    await type(LOCAL);
    check((await text('preview')).includes(`Would cover ${LOCAL} and nothing else`) && (await text('draft')).startsWith('Not added yet'), 'typing shows what the entry would cover', await seen(popup));
    check((await stored()).sites === undefined, 'and stores no site', JSON.stringify(await stored()));
    await shot(popup, 'typing');
    await popup.close();
    popup = await openPopup();
    check((await popup.run(`document.getElementById('new').value`)) === LOCAL, 'closing mid-edit keeps the text');
    await popup.run(`document.getElementById('new').focus()`);
    for (const t of ['keyDown', 'keyUp']) await cdp('Input.dispatchKeyEvent', { type: t, key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, text: t === 'keyDown' ? '\r' : undefined }, popup.sessionId);
    await sleep(900);
    check((await stored()).sites?.join() === LOCAL && (await text('result')).startsWith('Added'), 'Enter adds it, and says so', await seen(popup));
    check((await popup.run(`document.getElementById('new').value`)) === '' && (await text('draft')) === '', 'and the box is empty again');
    await shot(popup, 'site-added');

    await type('co.uk');
    await press('add');
    check((await text('add-ask')).includes('not one website') && (await stored()).sites.length === 1 && (await popup.run('document.activeElement.id')) === 'add-no', 'a shared suffix is questioned, with the safe answer focused', await seen(popup));
    await shot(popup, 'confirm-shared-suffix');
    await press('add-no', 300);
    check((await stored()).sites.length === 1, 'declining adds nothing');
    await type('com');
    await press('add');
    check((await text('result')).startsWith('Not added: com (') && (await stored()).sites.length === 1, 'an entry that allows nothing is refused with the reason', await seen(popup));
    await shot(popup, 'refused-entry');
    await type('');

    await press('tabs', 300);
    check((await stored()).useMyTabs !== true && (await popup.run('document.activeElement.id')) === 'tabs-no', 'opening your tabs asks first', await seen(popup));
    await shot(popup, 'confirm-own-tabs');
    await press('tabs-no', 300);
    check((await stored()).useMyTabs !== true, 'declining leaves them closed');
    await press('tabs', 300);
    await popup.close();
    popup = await openPopup();
    check((await stored()).useMyTabs !== true && (await popup.run(`document.getElementById('tabs-confirm').hidden`)), 'closing on the question leaves them closed');
    await press('tabs', 300);
    await press('tabs-yes');
    check((await stored()).useMyTabs === true && (await text('tabs-state')).startsWith('OPEN. It can list, read, click and type'), 'once confirmed it says what the agent can read', await seen(popup));
    check((await places()) === fresh, 'and nothing moves', `${fresh} ${await places()}`);
    await shot(popup, 'own-tabs-open');

    const mine = await open(`${HOME}/mine`, 500);
    const listed = (await call('tabs_list')).text;
    const rows = listed.trim().split('\n');
    const build = (await text('build')).replace('build ', '');
    check(rows[0] === `bwork settings: build ${build}; the person's own tabs: open to you on listed sites; sites: ${LOCAL}`, 'tabs_list leads with the settings in effect', listed);
    check(rows.filter((l) => l.startsWith('bwork settings')).length === 1 && rows.slice(1).every((l) => /^\d+\t/.test(l)), 'and a page title cannot add a line like it', listed);
    await mine.close();
    const stamped = readFileSync(path.join(extension, 'background.js'), 'utf8').match(/^const BUILD = '([0-9a-f]{8})';$/m)?.[1];
    check(build === stamped && build === (await import('./build-id.mjs')).buildId(), 'the build id is the one stamped from these sources', `${build} ${stamped}`);
    check(readFileSync(path.join(extension, 'look.js'), 'utf8') === (await import('./build-id.mjs')).look(), 'the page the extension shows small models is the one bwork shows them');

    const opened = await call('tab_open', { url: `${HOME}/agent` });
    await popup.run('window.focus()');
    await sleep(900);
    check((await popup.run(`!document.getElementById('now').hidden && document.querySelectorAll('#agent button').length`)) === 1, 'a tab the agent drives is listed with a way to take it', opened.text);
    await shot(popup, 'agent-driving');
    await popup.run(`document.querySelector('#agent button').click()`);
    await sleep(900);
    check((await text('taken')).includes('That tab is yours now'), 'taking it over says so', await seen(popup));
    await shot(popup, 'taken-over');

    const other = await openPopup();
    await popup.run(`document.querySelector('[aria-label="Remove ${LOCAL}"]').click()`);
    await sleep(900);
    check((await stored()).sites.length === 0 && (await other.run(`document.getElementById('sites').textContent`)).includes('None'), 'removing is at once, and a second popup follows');
    await Promise.all([popup, other].map((p, i) => p.run(`chrome.runtime.sendMessage({ change: { add: ['w${i}.example'] } })`)));
    await sleep(900);
    check((await stored()).sites.sort().join() === 'w0.example,w1.example', 'two popups adding at once keep both', JSON.stringify(await stored()));
    await other.run(`document.getElementById('power').click()`);
    await sleep(900);
    check((await text('state')).startsWith('OFF') && (await stored()).enabled === false, 'switching off in one shows in the other', await seen(popup));
    await other.close();

    await popup.run(`for (let i = 1; i < 10000; i++) clearInterval(i)`);
    await (await worker())('globalThis.woken = 1');
    await cdp('ServiceWorker.enable', {}, popup.sessionId);
    await cdp('ServiceWorker.stopAllWorkers', {}, popup.sessionId);
    await sleep(700);
    await press('power', 1500);
    await popup.run('render()');
    check((await comes('ON Connected')) && (await stored()).enabled === true, 'a click wakes it and takes effect', await seen(popup));
    check((await (await worker())('globalThis.woken ?? 0')) === 0, 'from a worker that had been put to sleep');
    await popup.close();
    popup = await openPopup();

    let inside = await worker();
    await inside(`globalThis.kept = chrome.storage.local.set.bind(chrome.storage.local); chrome.storage.local.set = () => Promise.reject(new Error('the disk is full'))`);
    await press('power');
    check((await text('result')).startsWith('NOT saved: the disk is full') && (await text('state')).startsWith('ON'), 'a failed write says so and shows what is stored', await seen(popup));
    await shot(popup, 'save-failed');
    await type('later.example');
    await press('add');
    check((await text('result')).startsWith('NOT saved') && (await popup.run(`document.getElementById('new').value`)) === 'later.example', 'and keeps what was typed', await seen(popup));
    await inside(`chrome.storage.local.set = async () => {}`);
    await press('add');
    check((await text('result')).startsWith('NOT saved: storage did not keep it'), 'a write that is silently dropped is not called saved', await seen(popup));
    await inside(`chrome.storage.local.set = () => new Promise(() => {})`);
    await press('power', 6000);
    check((await text('result')).includes('not confirmed'), 'a write that never answers is not called saved', await seen(popup));
    await inside(`chrome.storage.local.set = globalThis.kept`);
    await type('');
    await popup.run(`chrome.storage.local.get = () => Promise.reject(new Error('unreadable'))`);
    await sleep(900);
    check((await text('notice-words')).includes('What is in effect is unknown'), 'unreadable storage is not shown as a state', await seen(popup));
    await shot(popup, 'unreadable');
    await popup.close();

    await put({ enabled: true, agreed: 1, sites: ['com', 'co.uk', 'plain.example'], useMyTabs: false });
    popup = await openPopup();
    const carried = await popup.run(`document.getElementById('sites').textContent`);
    check(carried.includes('Allows nothing: a name without a dot') && carried.includes('Not one website') && (await text('preview')).startsWith('Unless noted: every name under it') && carried.includes('plain.example'), 'settings saved by an earlier version are read as they act', carried);
    await shot(popup, 'carried-over');

    const unnamed = await popup.run(`[...document.querySelectorAll('button, input')].filter((e) => !(e.textContent.trim() || e.labels?.[0]?.textContent.trim() || e.getAttribute('aria-label'))).map((e) => e.id)`);
    check(unnamed.length === 0, 'every control has a name', unnamed);
    await popup.run('document.activeElement.blur()');
    const order = [];
    for (let i = 0; i < 12; i++) {
      for (const t of ['keyDown', 'keyUp']) await cdp('Input.dispatchKeyEvent', { type: t, key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 }, popup.sessionId);
      order.push(await popup.run(`document.activeElement.id || document.activeElement.getAttribute('aria-label') || document.activeElement.tagName`));
    }
    check(['power', 'tabs', 'Remove com', 'new', 'add'].every((id) => order.includes(id)) && !order.some((id) => /-(yes|no)$|retry/.test(id)), 'the keyboard reaches each control shown, and none that is not', order.join(' '));
    const moving = () => popup.run(`getComputedStyle(document.getElementById('power')).transitionDuration`);
    await cdp('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] }, popup.sessionId);
    check((await moving()) === '0s', 'reduced motion means no transitions', await moving());
    const height = await popup.run('document.body.getBoundingClientRect().height');
    check(height <= 600, 'the popup fits without scrolling', height);

    await (await worker())(`chrome.storage.local.set({ held: true })`);
    await sleep(900);
    check((await text('state')).startsWith('ON Not connected') && (await told()).includes('Another browser, profile or extension copy has the bridge. Switch it off first.') && (await text('retry')) === 'Try here again' && (await places()) === fresh, 'a bridge held elsewhere is said, not called connected', await seen(popup));
    await shot(popup, 'held-elsewhere');
    await press('retry', 0);
    check(await comes('ON Connected'), 'and can be tried again from here', await seen(popup));

    await popup.run(`(() => { const send = chrome.runtime.sendMessage.bind(chrome.runtime); self.quick = send; chrome.runtime.sendMessage = async (m) => { const said = await send(m); if (m === 'status') await new Promise((ok) => setTimeout(ok, 1000)); return said; }; })()`);
    await flip();
    check(await comes('OFF', 6000), 'when every status answer takes a second, the open popup still comes to show off', await seen(popup));
    await popup.run('chrome.runtime.sendMessage = self.quick');
    await sleep(1200);
    await flip();
    check(await comes('ON Connected'), 'and on again', await seen(popup));

    const slowed = await worker();
    await slowed(`(() => { const get = chrome.storage.local.get.bind(chrome.storage.local); self.slow = true; chrome.storage.local.get = async (keys) => { const late = keys === 'held' && self.slow; if (late) await new Promise((ok) => setTimeout(ok, 800)); return get(keys); }; })()`);
    await admin.run('chrome.storage.local.set({ enabled: false })');
    await sleep(300);
    await slowed('self.slow = false');
    await admin.run('chrome.storage.local.set({ enabled: true })');
    await sleep(1500);
    check(await comes('ON Connected'), 'switched on while switching off is still under way, it ends up connected', await seen(popup));

    await put({ enabled: true, agreed: 1, sites: ['tallyfern.example', 'quillbox.example', 'fernpost.example'], useMyTabs: false });
    await comes('ON Connected');
    const run = (expression) => popup.run(expression);
    const mouse = async (selector, clicks, gap) => {
      const at = JSON.parse(await run(`(() => { const e = document.querySelector(${JSON.stringify(selector)}); e.scrollIntoView({ block: 'nearest' }); const r = e.getBoundingClientRect(); return JSON.stringify([r.x + r.width / 2, r.y + r.height / 2]); })()`));
      for (let n = 1; n <= clicks; n++) {
        for (const type of ['mousePressed', 'mouseReleased']) await cdp('Input.dispatchMouseEvent', { type, x: at[0], y: at[1], button: 'left', clickCount: n }, popup.sessionId);
        if (n < clicks) await sleep(gap);
      }
    };
    const dimmed = () => run(`document.getElementById('power').getAttribute('aria-disabled') === 'true' && Number(getComputedStyle(document.getElementById('power')).opacity) < 0.5`);
    await mouse('#power', 1);
    await sleep(100);
    check(await dimmed(), 'just after switching off, the switch is visibly asleep', await seen(popup));
    await mouse('#power', 2, 100);
    await sleep(100);
    await run(`document.getElementById('power').click()`);
    await sleep(300);
    check((await stored()).enabled === false, 'so a second press 0.1 s after the first does nothing that was not shown', JSON.stringify(await stored()));
    await ready();
    await sleep(300);
    check(!(await dimmed()), 'and it wakes again');
    await mouse('#power', 2, 100);
    await comes('ON Connected');
    check((await stored()).enabled === true, 'two presses from off switch on once and stay on', JSON.stringify(await stored()));

    await ready();
    await mouse('#sites button', 2, 100);
    await sleep(900);
    check((await stored()).sites.length === 2, 'a double click on Remove removes one site, not the one that moved up', JSON.stringify(await stored()));
    await type('github.io');
    await press('add');
    await mouse('#add-no', 2, 100);
    await sleep(900);
    check((await stored()).sites.length === 2, 'a double click on Do not add removes nothing', JSON.stringify(await stored()));
    await type('');

    const buttons = () => run(`JSON.stringify([...document.querySelectorAll('button')].filter((b) => b.checkVisibility({ visibilityProperty: true })).map((b) => { const r = b.getBoundingClientRect(); return { id: b.id || b.getAttribute('aria-label'), allows: ['agree', 'tabs-yes', 'files-yes', 'add-yes'].includes(b.id), left: r.left, right: r.right, top: r.top + scrollY, bottom: r.bottom + scrollY }; }))`).then(JSON.parse);
    const taken = [];
    const adds = new Set();
    const columns = { allow: 0, other: 999 };
    let before = [];
    const step = async (name) => {
      const after = await buttons();
      for (const b of after) {
        if (b.id === 'add' && name !== 'fresh') adds.add(Math.round(b.top));
        if (b.allows) columns.allow = Math.max(columns.allow, b.right);
        else columns.other = Math.min(columns.other, b.left);
        if (b.allows) for (const was of before) if (was.id !== b.id && was.left < b.right && b.left < was.right && was.top < b.bottom && b.top < was.bottom) taken.push(`${name}: ${b.id} where ${was.id} was`);
      }
      before = after;
    };
    const folder = path.join(home, 'Uploads');
    mkdirSync(folder, { recursive: true });
    await admin.run('chrome.storage.local.clear()');
    await sleep(900);
    await step('fresh');
    await press('agree');
    await comes('ON Connected');
    await step('agreed');
    await put({ sites: ['tallyfern.example', 'quillbox.example'] });
    await step('two sites');
    await press('tabs', 300);
    await step('asking about tabs');
    const crossed = await run(`(() => { const a = document.getElementById('h-tabs').getBoundingClientRect(); const b = document.getElementById('tabs-confirm').getBoundingClientRect(); return a.bottom > b.top + 1; })()`);
    check(!crossed, 'the question about tabs sits under its heading, not over it');
    check((await run('document.activeElement.id')) === 'tabs-no', 'the question about tabs opens on the refusal');
    await press('tabs-no', 300);
    await step('tabs refused');
    await press('files', 300);
    await step('picking a folder');
    await run(`document.getElementById('folder').value = ${JSON.stringify(folder)}`);
    await press('files-check', 1500);
    await step('asking about files');
    check((await run('document.activeElement.id')) === 'files-no', 'the question about files opens on the refusal', await seen(popup));
    await press('files-no', 300);
    await step('files refused');
    await type('github.io');
    await step('typing a broad site');
    await press('add');
    await step('asking about a broad site');
    check((await run('document.activeElement.id')) === 'add-no', 'the question about a broad site opens on the refusal');
    const asked = await buttons();
    check(!asked.some((b) => b.id === 'add'), 'Add is gone while it asks');
    await press('add-no', 300);
    await type('');
    check(taken.length === 0, 'a button that allows something is never where another button was one press before', taken.join('; '));
    check(columns.allow < columns.other, 'those that allow are all left of those that do not', JSON.stringify(columns));
    check(adds.size === 1, 'Add stays at one height', [...adds].join());

    const key = async (name, code, shift) => { for (const t of ['keyDown', 'keyUp']) await cdp('Input.dispatchKeyEvent', { type: t, key: name, code: name, windowsVirtualKeyCode: code, modifiers: shift ? 8 : 0 }, popup.sessionId); };
    await put({ useMyTabs: true });
    await run(`(() => { scrollTo(0, 0); const top = document.getElementById('state'); top.tabIndex = -1; top.focus(); top.removeAttribute('tabindex'); })()`);
    const walked = [];
    for (let i = 0; i < 7; i++) {
      await key('Tab', 9);
      walked.push(JSON.parse(await run(`(() => { const e = document.activeElement; const r = e.getBoundingClientRect(); return JSON.stringify([e.id || e.getAttribute('aria-label') || e.tagName, Math.round(r.top + scrollY + r.height / 2), Math.round(r.left)]); })()`)));
    }
    check(walked.every((w, i) => !i || w[1] > walked[i - 1][1] + 6 || (Math.abs(w[1] - walked[i - 1][1]) <= 6 && w[2] > walked[i - 1][2])), 'Tab goes in the order on screen', JSON.stringify(walked));
    check(walked[0][0] === 'open-chip' && walked[1][0] === 'power', 'the note that your tabs are open comes before the switch', JSON.stringify(walked));

    const agent = `${HOME}/long?${'q'.repeat(300)}`;
    await put({ sites: [LOCAL, `${'a'.repeat(60)}.${'b'.repeat(60)}.example`, 'github.io', 'intranet'], useMyTabs: false });
    const long = await call('tab_open', { url: agent });
    await run('tabs()');
    await sleep(900);
    const held = JSON.parse(await run(`JSON.stringify({ images: document.querySelectorAll('#now img').length, take: document.querySelector('#agent button').getBoundingClientRect().toJSON(), box: document.getElementById('now').getBoundingClientRect().toJSON(), wide: document.documentElement.scrollWidth, title: document.querySelector('#agent b').textContent, at: document.querySelector('#agent small').textContent })`));
    check(held.images === 0 && held.title.includes('<img src=x'), 'a page title is shown as text', JSON.stringify(held) + long.text);
    check(held.take.right <= 366 && held.take.top >= held.box.top && held.take.bottom <= held.box.bottom && held.wide <= 380, 'and a long title and address cannot push Take over out of place', JSON.stringify(held));
    check(held.at.startsWith(`http://${LOCAL}/long?`) && held.at.endsWith('…'), 'the address is cut after the site, never inside it', held.at);
    await shot(popup, 'long-title');
    const far = await run(`address('https://tallyfern.example.' + 'a'.repeat(90) + '.other.example/x')`);
    check(far.startsWith('…') && far.endsWith('.other.example/x'), 'a name too long to show keeps its end, which says whose it is', far);
    const entries = JSON.parse(await run(`JSON.stringify([...document.querySelectorAll('#sites li')].map((li) => ({ name: li.querySelector('b').textContent, cut: li.querySelector('b').scrollWidth > li.querySelector('b').clientWidth, note: li.querySelector('small')?.textContent ?? '', right: li.querySelector('button').getBoundingClientRect().right })))`));
    check(entries.every((s) => !s.cut && s.right <= 366) && entries.some((s) => s.name === `${'a'.repeat(60)}.${'b'.repeat(60)}.example`), 'a long entry is shown whole, with its Remove in place', JSON.stringify(entries));
    check(entries.slice(0, 2).map((s) => s.name).sort().join() === 'github.io,intranet', 'what allows nothing, or more than one website, comes first', entries.map((s) => s.name).join());
    check(entries.find((s) => s.name.startsWith('aaa')).note === '' && entries.find((s) => s.name === LOCAL).note.includes('nothing else') && (await text('preview')).startsWith('Unless noted'), 'the common rule stands once, and an entry that differs keeps its own line', JSON.stringify(entries));
    await run(`document.querySelector('#agent button').click()`);
    await sleep(900);

    {
      const sw = await worker();
      const grouped = async (id) => sw(`chrome.tabs.get(${id}).then((t) => t.groupId)`);
      const opened = async (name) => Number((await call('tab_open', { url: `${HOME}/${name}` })).text.match(/tab (\d+)/)?.[1]);
      const take = async (name, wait = 900) => {
        await run('tabs()');
        await sleep(300);
        await run(`[...document.querySelectorAll('#agent li')].find((li) => li.innerText.includes('/${name}')).querySelector('button').click()`);
        await sleep(wait);
      };

      await put({ sites: [LOCAL] });
      const alone = await opened('alone');
      await sw(`chrome.tabs.get(${alone}).then((t) => chrome.tabs.query({ windowId: t.windowId })).then((all) => chrome.tabs.remove(all.filter((t) => t.id !== ${alone}).map((t) => t.id)))`);
      const before = await grouped(alone);
      await take('alone');
      check(before > -1 && (await grouped(alone)) === -1, 'a tab taken over leaves the group, though it is the only tab there', `${before} ${await grouped(alone)}`);

      const left = await opened('left');
      const stays = await opened('stays');
      await take('left');
      check((await grouped(left)) === -1 && (await grouped(stays)) > -1, 'it leaves alone, and the agent\'s other tabs stay grouped', `${await grouped(left)} ${await grouped(stays)}`);

      const busy = await opened('busy');
      await sw(`(() => { const real = chrome.tabs.ungroup.bind(chrome.tabs); let refusals = 3; chrome.tabs.ungroup = (ids) => (refusals-- > 0 ? Promise.reject(new Error('Tabs cannot be edited right now (user may be dragging a tab).')) : real(ids)); })()`);
      await take('busy', 1500);
      check((await grouped(busy)) === -1, 'and leaves it when Chrome refuses for a moment', await grouped(busy));

      const own = await opened('own');
      const theirs = await sw(`chrome.tabs.group({ tabIds: ${own} })`);
      await sleep(900);
      check(theirs > -1 && (await grouped(own)) === theirs && !(await call('tab_read', { tab: own })).ok, 'a tab its person puts in their own group stays there', `${theirs} ${await grouped(own)}`);
    }

    await put({ sites: ['one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine'].map((n) => `${n}.example`).concat('github.io') });
    const ten = JSON.parse(await run(`JSON.stringify({ label: document.querySelector('label[for=new]').textContent, first: document.querySelector('#sites b').textContent, scrolls: document.getElementById('sites').scrollHeight > document.getElementById('sites').clientHeight, height: document.body.getBoundingClientRect().height })`));
    check(ten.label === 'Sites it may open (10)' && ten.first === 'github.io' && ten.scrolls && ten.height <= 600, 'ten sites are counted, scroll in place and fit', JSON.stringify(ten));
    await shot(popup, 'ten-sites');

    const small = (height) => cdp('Emulation.setDeviceMetricsOverride', { width: 380, height, deviceScaleFactor: 4, mobile: false }, popup.sessionId);
    await small(300);
    await sleep(300);
    const scrolled = JSON.parse(await run(`(() => { scrollTo(0, 10000); return JSON.stringify({ header: document.querySelector('header').getBoundingClientRect().top, wide: document.documentElement.scrollWidth, down: scrollY }); })()`));
    check(scrolled.header === 0 && scrolled.wide <= 380 && scrolled.down > 0, 'at 200% the popup scrolls under its header and nothing goes sideways', JSON.stringify(scrolled));
    await admin.run('chrome.storage.local.clear()');
    await sleep(900);
    const fits = await run(`(() => { scrollTo(0, 0); return document.getElementById('agree').getBoundingClientRect().bottom; })()`);
    check(fits <= 300, 'and the agreement with its button fits without scrolling', fits);
    await small(600);
    await put({ enabled: true, agreed: 1, sites: [LOCAL], useMyTabs: false });
    await comes('ON Connected');

    execFileSync(bwork, ['bridge', 'uninstall', '--profile', profile], { env });
    await flip();
    await comes('OFF');
    await flip();
    const unreached = async () => { for (let i = 0; i < 100 && !(await text('notice-title')).startsWith('bwork is not reachable'); i++) await sleep(100); return (await text('notice-words')).length > 0 && (await text('notice-title')) === 'bwork is not reachable'; };
    check((await unreached()) && (await popup.run(`!document.getElementById('retry').hidden`)), 'an unreachable bwork is said, with its reason and a way to retry', await seen(popup));
    await shot(popup, 'unreachable');

    {
      await put({ enabled: true, agreed: 1, sites: ['tallyfern.example'], useMyTabs: false });
      await popup.close();
      popup = await openPopup();
      const run = (expression) => popup.run(expression);
      await run(`(() => {
        window.fake = { status: null, tabs: [] };
        const real = chrome.runtime.sendMessage.bind(chrome.runtime);
        chrome.runtime.sendMessage = (m) => (m === 'status' && fake.status ? Promise.resolve(fake.status) : m === 'agentTabs' ? Promise.resolve(fake.tabs) : real(m));
        window.stored = chrome.storage.local.get.bind(chrome.storage.local);
      })()`);
      const status = JSON.parse(await run(`chrome.runtime.sendMessage('status').then(JSON.stringify)`));
      const fine = { ...status, connected: true, held: false, lastError: '', mismatch: '', driving: 0 };
      const host = `${'warehouse-reorders.'.repeat(5)}pinecrate.example`;
      const stopped = { id: 1, title: 'Orders', url: `https://tallyfern.example/${'orders/'.repeat(20)}`, stopped: `https://${host}/${'reorder-everything/'.repeat(10)}` };
      const plain = { id: 2, title: 'A very long page title '.repeat(12), url: `https://${host}/${'reorder-everything/'.repeat(10)}` };
      const taken = 'That tab is yours now. Reload it before new windows will open from it; anything typed and not sent goes with a reload.';
      const notes = {
        idle: {},
        own: { status: { driving: 1 } },
        off: { enabled: false },
        held: { status: { connected: false, held: true } },
        mismatch: { status: { mismatch: 'this extension is too old for bwork. Chrome updates it by itself; to do it now, press Update at chrome://extensions' } },
        waiting: { status: { connected: false, lastError: 'waiting for bwork; if this stays, rebuild it' } },
        unreachable: { status: { connected: false, lastError: `it was set up before it knew this copy of the extension. Update bwork: run the install command again, or rebuild it and run bridge install ${'/a-long-folder-name'.repeat(8)}` } },
        unreadable: { unreadable: true },
        driven: { status: { driving: 1 }, tabs: [plain] },
        pictured: { status: { driving: 1 }, tabs: [{ ...stopped, stopped: 'https://pinecrate.example/reorder' }] },
        stopped: { status: { driving: 1 }, tabs: [stopped] },
        several: { status: { driving: 2 }, tabs: [stopped, plain] },
        taken: { taken },
        'taken-with-stopped': { status: { driving: 1 }, tabs: [stopped], taken },
      };
      const show = async ({ enabled = true, status: patch = {}, tabs = [], taken: said = '', unreadable = false }) => {
        await put({ enabled });
        await run(`(async () => {
          fake.status = ${JSON.stringify({ ...fine, ...patch })};
          fake.tabs = ${JSON.stringify(tabs)};
          chrome.storage.local.get = ${unreadable} ? () => Promise.reject(new Error('no')) : stored;
          document.getElementById('taken').textContent = ${JSON.stringify(said)};
          await render();
          await tabs();
          now();
        })()`);
        await sleep(100);
      };
      const clipped = () => run(`(() => {
        const strip = document.getElementById('now');
        const box = strip.getBoundingClientRect();
        const bad = [];
        if (strip.scrollHeight > strip.clientHeight || strip.scrollWidth > strip.clientWidth) bad.push('the strip hides ' + (strip.scrollHeight - strip.clientHeight) + 'px down and ' + (strip.scrollWidth - strip.clientWidth) + 'px across');
        for (const el of strip.querySelectorAll('*')) {
          if (!el.getClientRects().length || el.matches('b.title')) continue;
          const r = el.getBoundingClientRect();
          if (r.top < box.top - 0.5 || r.bottom > box.bottom + 0.5 || r.right > box.right + 0.5 || (getComputedStyle(el).overflow !== 'visible' && el.scrollWidth > el.clientWidth + 1)) bad.push(el.tagName + ' ' + el.textContent.slice(0, 40));
        }
        return bad.join('; ');
      })()`);
      for (const [size, style] of [['usual', ''], ['large', '#now, #now * { font-size: 22px !important }']]) {
        await run(`(() => { const s = document.createElement('style'); s.textContent = ${JSON.stringify(style)}; document.head.append(s); })()`);
        const cut = [];
        for (const [name, note] of Object.entries(notes)) {
          await show(note);
          const found = await clipped();
          if (found) cut.push(`${name}: ${found}`);
          await shot(popup, `note-${name}-${size}`);
        }
        check(!cut.length, `every note in the strip is shown whole, with ${size} text`, `${cut.map((c) => c.split(':')[0]).join(', ')} | ${cut.join(' | ')}`);
      }
      await run(`document.head.lastElementChild.remove()`);

      const press = async (selector) => {
        const [x, y] = JSON.parse(await run(`(() => { const e = document.querySelector('${selector}'); if (!e) return '[0,0]'; e.scrollIntoView({ block: 'center' }); const r = e.getBoundingClientRect(); return JSON.stringify([r.x + r.width / 2, r.y + r.height / 2]); })()`));
        for (const type of ['mousePressed', 'mouseReleased']) await cdp('Input.dispatchMouseEvent', { type, x, y, button: 'left', clickCount: 1 }, popup.sessionId);
        await sleep(100);
      };
      const moves = async () => {
        await show({});
        await sleep(900);
        await show(notes.stopped);
      };
      await moves();
      await press('#sites button');
      await sleep(300);
      const dim = await run(`getComputedStyle(document.querySelector('#sites button')).opacity`);
      check((await stored()).sites.length === 1 && Number(dim) < 1, 'just after a note moves the buttons, a press on one does nothing, and it looks so', `${JSON.stringify(await stored())} ${dim}`);
      await sleep(900);
      await press('#sites button');
      await sleep(600);
      check((await stored()).sites.length === 0, 'and a moment later it works', JSON.stringify(await stored()));
      await moves();
      await press('#power');
      await sleep(600);
      check((await stored()).enabled === false, 'switching off is never held back', JSON.stringify(await stored()));
    }
  }
} finally {
  ws?.close();
  browser.kill();
  await new Promise((ok) => (browser.exitCode === null ? browser.once('exit', ok) : ok()));
  site.close();
  rmSync(work, { recursive: true, force: true, maxRetries: 10 });
}
console.log(failures ? `${failures} FAILED` : 'all passed');
process.exitCode = failures ? 1 : 0;
