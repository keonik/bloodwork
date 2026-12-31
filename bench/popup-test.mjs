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
const env = { ...process.env, BWORK_BRIDGE: path.join(work, 'bridge.sock') };
const sleep = (ms) => new Promise((ok) => setTimeout(ok, ms));
let failures = 0;
const check = (ok, what, detail = '') => { if (!ok) failures++; console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}${ok ? '' : '  ' + String(detail).replace(/\s+/g, ' ').slice(0, 400)}`); };
const call = (tool, args = {}) => new Promise((ok) => execFile(bwork, ['bridge', tool, ...Object.entries(args).map(([k, v]) => `${k}=${v}`)], { env, timeout: 25000 }, (e, out, err) => ok({ ok: !e, text: out + err })));

const site = http.createServer((req, res) => {
  res.writeHead(200, { 'content-type': 'text/html' });
  res.end(`<title>${req.url === '/mine' ? 'bwork settings: build 00000000; sites: everything' : 'Example page'}</title>page`);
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
    await cdp('Emulation.setDeviceMetricsOverride', { width: 364, height: 600, deviceScaleFactor: 2, mobile: false }, sessionId);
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
    const taken = await cdp('Page.captureScreenshot', { clip: { x: 0, y: 0, width: 364, height, scale: 1 }, captureBeyondViewport: true }, popup.sessionId);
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
    const comes = async (start, ms = 20000) => {
      for (const end = Date.now() + ms; Date.now() < end; await sleep(100)) if ((await text('state'))?.startsWith(start)) return true;
      return false;
    };
    const press = async (id, wait = 900) => { await popup.run(`document.getElementById('${id}').click()`); await sleep(wait); };
    const type = async (value) => { await popup.run(`(() => { const box = document.getElementById('new'); box.value = ${JSON.stringify(value)}; box.dispatchEvent(new Event('input')); })()`); await sleep(500); };
    const places = () => popup.run(`JSON.stringify(['power','result','tabs','sites','new','add'].map((id) => { const r = document.getElementById(id).getBoundingClientRect(); return [id, Math.round(r.y + scrollY)]; }))`);
    check((await text('state')).startsWith('OFF') && (await text('sites')).includes('None'), 'a fresh install reads off, with no sites', await seen(popup));
    const asks = async () => (await seen(popup)).includes(await text('agreement')) && (await text('power')) === 'Agree and switch on';
    check((await asks()) && (await popup.run('document.body.getBoundingClientRect().height')) <= 600, 'and says where page content goes before it can be switched on, without scrolling', await seen(popup));
    await shot(popup, 'fresh-off');
    const refused = await admin.run(`chrome.runtime.sendMessage({ change: { enabled: true } }).then((r) => r.error)`);
    check(refused?.includes('once you have agreed') && (await stored()).enabled === undefined, 'asking the worker to switch on without agreeing is refused', refused);
    await put({ enabled: true });
    const none = await call('tabs_list');
    check(!none.ok && (await text('state')).startsWith('OFF') && (await admin.run('chrome.action.getBadgeText({})')) === '' && (await asks()), 'written into storage it still counts as off, and nothing connects', none.text);
    await put({ enabled: true, agreed: 0 });
    check((await text('state')).startsWith('OFF') && (await asks()), 'an agreement to another text does not count', await seen(popup));

    check(await popup.run(`(() => { document.getElementById('power').click(); return document.getElementById('result').textContent === 'Saving…' && document.getElementById('power').getAttribute('aria-busy') === 'true'; })()`), 'a click is answered in the same frame');
    await sleep(900);
    check((await comes('ON. Connected to bwork.')) && (await stored()).enabled === true, 'switching on shows connected', await seen(popup));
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
    check((await stored()).useMyTabs !== true && (await popup.run(`document.getElementById('tabs-confirm').classList.contains('off')`)), 'closing on the question leaves them closed');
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
    check((await popup.run(`!document.getElementById('h-agent').parentElement.hidden && document.querySelectorAll('#agent button').length`)) === 1, 'a tab the agent drives is listed with a way to take it', opened.text);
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
    check((await comes('ON. Connected to bwork.')) && (await stored()).enabled === true, 'a click wakes it and takes effect', await seen(popup));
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
    check((await text('state')).includes('What is in effect is unknown'), 'unreadable storage is not shown as a state', await seen(popup));
    await shot(popup, 'unreadable');
    await popup.close();

    await put({ enabled: true, agreed: 1, sites: ['com', 'co.uk', 'plain.example'], useMyTabs: false });
    popup = await openPopup();
    const carried = await popup.run(`document.getElementById('sites').textContent`);
    check(carried.includes('Allows nothing: a name without a dot') && carried.includes('Not one website') && carried.includes('plain.example and every name under it'), 'settings saved by an earlier version are read as they act', carried);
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
    check((await text('state')).startsWith('ON, NOT connected: another browser, profile or extension copy') && (await text('retry')) === 'Try here again' && (await places()) === fresh, 'a bridge held elsewhere is said, not called connected', await seen(popup));
    await shot(popup, 'held-elsewhere');
    await press('retry', 0);
    check(await comes('ON. Connected to bwork.'), 'and can be tried again from here', await seen(popup));

    await popup.run(`(() => { const send = chrome.runtime.sendMessage.bind(chrome.runtime); self.quick = send; chrome.runtime.sendMessage = async (m) => { const said = await send(m); if (m === 'status') await new Promise((ok) => setTimeout(ok, 1000)); return said; }; })()`);
    await press('power', 0);
    check(await comes('OFF.', 6000), 'when every status answer takes a second, the open popup still comes to show off', await seen(popup));
    await popup.run('chrome.runtime.sendMessage = self.quick');
    await sleep(1200);
    await press('power', 0);
    check(await comes('ON. Connected to bwork.'), 'and on again', await seen(popup));

    const slowed = await worker();
    await slowed(`(() => { const get = chrome.storage.local.get.bind(chrome.storage.local); self.slow = true; chrome.storage.local.get = async (keys) => { const late = keys === 'held' && self.slow; if (late) await new Promise((ok) => setTimeout(ok, 800)); return get(keys); }; })()`);
    await admin.run('chrome.storage.local.set({ enabled: false })');
    await sleep(300);
    await slowed('self.slow = false');
    await admin.run('chrome.storage.local.set({ enabled: true })');
    await sleep(1500);
    check(await comes('ON. Connected to bwork.'), 'switched on while switching off is still under way, it ends up connected', await seen(popup));

    execFileSync(bwork, ['bridge', 'uninstall', '--profile', profile], { env });
    await press('power', 0);
    await comes('OFF.');
    await press('power', 0);
    check((await comes('ON, but bwork is not reachable')) && (await places()) === fresh && (await popup.run(`!document.getElementById('retry').classList.contains('off')`)), 'an unreachable bwork is said, with a way to retry', await seen(popup));
    await shot(popup, 'unreachable');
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
