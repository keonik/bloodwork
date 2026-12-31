import { execFile, execFileSync, spawn } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { appendFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';

const repo = process.cwd();
const bwork = process.env.BWORK ?? path.join(repo, 'build/bwork');
const chrome = readFileSync(path.join(process.env.BWORK_BROWSERS ?? path.join(os.homedir(), '.cache/bwork/browsers'), 'chromium.path'), 'utf8').trim();
const work = realpathSync(mkdtempSync('/tmp/bwork-upload.'));
const profile = path.join(work, 'profile');
const home = path.join(work, 'home');
const folder = path.join(home, 'Uploads');
const env = { ...process.env, BWORK_BRIDGE: path.join(work, 'bridge.sock'), HOME: home };
const sleep = (ms) => new Promise((ok) => setTimeout(ok, ms));
let failures = 0;
const check = (ok, what, detail = '') => { if (!ok) failures++; console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}${ok ? '' : '  ' + String(detail).replace(/\s+/g, ' ').slice(0, 300)}`); };
const call = (tool, args = {}) => new Promise((ok) => execFile(bwork, ['bridge', tool, ...Object.entries(args).map(([k, v]) => `${k}=${v}`)], { env, timeout: 130000 }, (e, out, err) => ok({ ok: !e, text: out + err })));
const sha = (bytes) => createHash('sha256').update(bytes).digest('hex');

mkdirSync(path.join(folder, 'sub'), { recursive: true });
mkdirSync(path.join(home, 'Library'));
const note = Buffer.from('a note to send\n');
const big = randomBytes(3 * 1024 * 1024 + 17);
writeFileSync(path.join(folder, 'note.txt'), note);
writeFileSync(path.join(folder, 'sub/big.bin'), big);
writeFileSync(path.join(folder, 'slow.bin'), Buffer.alloc(45 * 1024 * 1024, 7));
writeFileSync(path.join(folder, '.hidden'), 'SECRET-HIDDEN');
writeFileSync(path.join(home, 'secret.txt'), 'SECRET-OUTSIDE');
symlinkSync('../secret.txt', path.join(folder, 'link.txt'));

const PAGE = `<title>form</title><form id="form">
<input type="file" id="f">
<input type="file" id="pdf" accept=".pdf,application/pdf">
<input type="file" id="off" disabled>
<input type="file" id="hidden" style="display:none">
<button type="button" id="pick" onclick="document.getElementById('hidden').click()">Choose file</button>
<button type="button" id="loose" onclick="const i=document.createElement('input');i.type='file';i.onchange=()=>got(i);i.click()">Attach</button>
<button type="button" id="nothing">Does nothing</button>
<button type="button" id="framed" onclick="document.querySelector('iframe').contentDocument.getElementById('inner').click()">Choose elsewhere</button>
<iframe srcdoc="<html onclick='if(event.isTrusted)parent.clicked=1'><input type=file id=inner>"></iframe></form>
<input type="file" id="alerting" onchange="alert('got it')">
<input type="file" id="hanging" onchange="for(;;){}">
<input type="file" id="leaving" onchange="location.href='/?gone'">
<div id="shadowed" style="width:200px;height:60px"></div>
<script>const under=document.createElement('iframe');under.style.cssText='width:200px;height:60px;border:0';under.srcdoc="<html onclick='if(event.isTrusted)top.clicked=1'>";document.getElementById('shadowed').attachShadow({mode:'open'}).append(under);
window.seen=[];async function got(i){const f=i.files[0];const d=await crypto.subtle.digest('SHA-256',await f.arrayBuffer());seen.push({id:i.id,name:f.name,type:f.type,size:f.size,sha:[...new Uint8Array(d)].map(x=>x.toString(16).padStart(2,'0')).join('')})}
document.getElementById('form').addEventListener('change',(e)=>got(e.target));</script>`;
const serve = async () => {
  const server = http.createServer((_, res) => { res.writeHead(200, { 'content-type': 'text/html' }); res.end(PAGE); });
  await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
  return { server, url: `http://127.0.0.1:${server.address().port}/`, entry: `127.0.0.1:${server.address().port}` };
};
const listed = await serve();
const other = await serve();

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
  const evaluate = (sessionId) => async (expression) => (await cdp('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true, userGesture: true }, sessionId)).result?.result?.value;
  await sleep(700);
  const openPopup = async () => {
    const { targetId } = (await cdp('Target.createTarget', { url: 'chrome-extension://jajjpklmcabeffnboiefoloohcfflmbp/popup.html' })).result;
    const run = evaluate(await attach(targetId));
    await sleep(900);
    return run;
  };
  const popup = await openPopup();
  const press = async (id, wait = 900) => { await popup(`document.getElementById('${id}').click()`); await sleep(wait); };
  const text = (id) => popup(`document.getElementById('${id}').textContent`);
  const stored = () => popup(`chrome.storage.local.get('upload').then((s) => JSON.stringify(s.upload ?? null))`);
  const settings = async (value) => { await popup(`chrome.storage.local.set(${JSON.stringify(value)})`); await sleep(900); };
  const choose = async (dir) => {
    if (await popup(`document.getElementById('files-pick').hidden`)) await press('files', 300);
    check(await popup(`!document.getElementById('files-confirm').offsetParent && !!document.getElementById('folder').offsetParent`), 'choosing shows the path box and not yet the confirmation');
    await popup(`document.getElementById('folder').value=${JSON.stringify(dir)}`);
    await press('files-check', 1500);
  };
  await settings({ enabled: true, agreed: 1, sites: [listed.entry], useMyTabs: false });

  const agentTab = async (url) => {
    const before = new Set((await targets()).map((t) => t.targetId));
    const id = (await call('tab_open', { url })).text.match(/tab (\d+)/)?.[1];
    const found = (await targets()).find((t) => !before.has(t.targetId));
    const sessionId = await attach(found.targetId);
    return { id, targetId: found.targetId, sessionId, run: evaluate(sessionId) };
  };
  let tab = await agentTab(listed.url);
  const send = (file, target = '#f', on = tab) => call('tab_upload', { tab: on.id, target, file });
  const got = async (on = tab) => { await sleep(300); return JSON.parse(await on.run('JSON.stringify(seen.splice(0))')); };
  const reload = async () => { await call('tab_goto', { tab: tab.id, url: listed.url }); };
  const dialogFree = async () => (await tab.run(`new Promise((ok) => { const i = document.createElement('input'); i.type = 'file'; i.oncancel = () => ok('asked'); setTimeout(() => ok('silent'), 1500); i.click(); })`)) === 'asked';
  check(await dialogFree(), 'before any upload a click on a file input asks the browser for a dialog');

  const off = await send('note.txt');
  check(!off.ok && off.text.includes('uploading is off'), 'with no folder chosen nothing is sent', off.text);

  await choose('~/Library');
  check((await text('result')).includes('nothing in Library') && (await stored()) === 'null', 'a refused folder is said and not set', await text('result'));
  await choose('~/Uploads');
  check((await text('files-ask')).includes(folder) && (await stored()) === 'null', 'the popup shows the resolved folder before anything is set', await text('files-ask'));
  check(await popup(`!document.getElementById('folder').offsetParent && !document.getElementById('files-check').offsetParent`), 'and the path box and Check are gone while it asks');
  await press('files-no', 300);
  check((await stored()) === 'null', 'declining leaves it off');
  await choose('~/Uploads');
  await press('files-yes');
  check((await stored()).includes(folder) && (await text('files-state')).includes(folder), 'confirming sets it, and the popup says so', `${await stored()} ${await text('files-state')}`);
  check((await text('result')) === 'Upload folder set.', 'and does not say it failed', await text('result'));

  for (const [target, file, bytes, how] of [['#f', 'note.txt', note, 'a file input'], ['#f', 'sub/big.bin', big, 'a file of several pieces'], ['#pick', 'note.txt', note, 'a button that opens a hidden input'], ['#loose', 'note.txt', note, 'a button whose input is never in the page'], ['#hidden', 'note.txt', note, 'a hidden input by its selector']]) {
    await reload();
    const said = await send(file, target);
    const [one] = await got();
    check(said.ok && one?.sha === sha(bytes) && one.name === path.basename(file) && one.size === bytes.length, `sends to ${how}, byte for byte`, `${said.text} ${JSON.stringify(one)}`);
  }
  await reload();
  await press('files', 0);
  await choose('~/Uploads');
  await press('files-yes');
  const sent = await popup(`document.getElementById('sent-list').textContent`);
  check(sent.includes(`note.txt to ${listed.entry}`) && sent.includes('big.bin to'), 'the popup lists what was sent, to where', sent);
  const height = await popup(`document.body.getBoundingClientRect().height`);
  check(height <= 600 && (await popup(`document.querySelectorAll('#agent button').length`)) === 1, 'with one site, one agent tab and a folder, the popup fits without scrolling', height);

  const missing = (await send('nothing.txt')).text;
  check(missing.includes('no such file in the upload folder'), 'a file that is not there', missing);
  for (const name of ['../secret.txt', path.join(home, 'secret.txt'), 'link.txt', '.hidden', 'sub', 'sub/../note.txt']) {
    const said = (await send(name)).text;
    check(said === missing, `'${name.replace(work, '…')}' is answered like a file that is not there`, said);
  }
  check((await got()).length === 0, 'and the page got none of them');

  for (const [target, part, what] of [['#pdf', 'accepts only', 'a type the input does not accept'], ['#off', 'disabled', 'a disabled input'], ['#nothing', 'does not take a file', 'a control that opens no chooser'], ['#form', '', 'something that is no control'], ['iframe', 'frame', 'a frame'], ['#framed', 'frame', 'a button whose chooser is inside a frame'], ['#none', 'no element matches', 'a target that is not there'], ['#shadowed', 'frame', 'a control with a frame under the pointer']]) {
    const said = await send('note.txt', target);
    check(!said.ok && said.text.includes(part), `refuses ${what}`, said.text);
    check(await dialogFree(), `and afterwards a click still asks for a dialog (${what})`);
  }
  check((await got()).length === 0, 'and the page got nothing from those');
  check((await tab.run('window.clicked??0')) === 0, 'and nothing was clicked inside the frame');

  const noted = async () => JSON.parse(await popup(`chrome.storage.local.get('sent').then((s) => JSON.stringify(s.sent ?? []))`));
  for (const [target, what] of [['#alerting', 'raises an alert'], ['#hanging', 'never returns'], ['#leaving', 'leaves the page']]) {
    await popup(`chrome.storage.local.remove('sent')`);
    const one = await agentTab(listed.url);
    const said = await send('note.txt', target, one);
    const [entry, ...more] = await noted();
    check(entry?.name === 'note.txt' && entry.site === listed.entry && !more.length && (said.ok ? !entry.unsure : /may have been given|was given/.test(said.text) && (entry.unsure === true) === said.text.includes('may have been given')), `a change handler that ${what}: the send is listed and the answer does not deny it`, `${said.text} ${JSON.stringify(entry)}`);
    await cdp('Target.closeTarget', { targetId: one.targetId });
  }
  await popup(`chrome.storage.local.remove('sent')`);
  await reload();
  const worker = evaluate(await attach((await cdp('Target.getTargets')).result.targetInfos.find((t) => t.type === 'service_worker' && t.url.includes('jajjpklmcabeffnboiefoloohcfflmbp')).targetId));
  await worker(`(()=>{const set=chrome.storage.local.set.bind(chrome.storage.local);self.__set=set;chrome.storage.local.set=(v)=>'sent' in v?Promise.reject(new Error('no room')):set(v)})()`);
  const unnoted = await send('note.txt');
  check(!unnoted.ok && unnoted.text.includes('nothing was given') && (await got()).length === 0, 'if the send cannot be listed, nothing is given', unnoted.text);
  await worker('chrome.storage.local.set=self.__set');

  await settings({ useMyTabs: true });
  const before = new Set((await targets()).map((t) => t.targetId));
  await cdp('Target.createTarget', { url: listed.url });
  await sleep(700);
  const yours = (await targets()).find((t) => !before.has(t.targetId));
  const mine = evaluate(await attach(yours.targetId));
  const yoursId = (await call('tabs_list')).text.split('\n').find((l) => l.includes('\tyours\t') && l.includes(listed.url))?.split('\t')[0];
  const theirs = await send('note.txt', '#f', { id: yoursId });
  check(!!yoursId && !theirs.ok && theirs.text.includes('only the agent\'s own tabs') && (await mine('seen.length')) === 0, 'your own tab is never given a file, even when open to the agent', theirs.text);
  const theirsAbsent = await send('nothing.txt', '#f', { id: yoursId });
  check(theirsAbsent.text === theirs.text, 'and is answered the same whether the file exists', `${theirs.text} / ${theirsAbsent.text}`);
  await cdp('Target.closeTarget', { targetId: yours.targetId });
  await settings({ useMyTabs: false });

  await settings({ sites: [other.entry] });
  const there = (await send('note.txt')).text;
  const absent = (await send('nothing.txt')).text;
  check(there === absent && there.includes('not on the allow list'), 'a tab on a site off the list is answered the same whether the file exists', `${there} / ${absent}`);
  await settings({ sites: [listed.entry] });

  for (const [what, act, part] of [
    ['the page leaves', () => tab.run(`location.href=${JSON.stringify(listed.url + '?again')}`), 'changed'],
    ['the folder is turned off', () => popup(`chrome.storage.local.remove('upload')`), 'folder was changed'],
    ['the bridge is switched off', () => popup(`chrome.storage.local.set({enabled:false})`), /switched off|went away/],
    ['the file is changed', () => appendFileSync(path.join(folder, 'slow.bin'), 'more'), 'changed while it was being sent'],
    ['bwork goes away', () => process.kill(Number(execFileSync('/bin/ps', ['-ax', '-o', 'pid=,ppid=,comm='], { encoding: 'utf8' }).split('\n').map((l) => l.trim().split(/\s+/)).find(([, ppid, ...comm]) => Number(ppid) === browser.pid && comm.join(' ').endsWith('bwork'))[0]), 'SIGKILL'), 'bwork'],
  ]) {
    await reload();
    const running = send('slow.bin');
    await sleep(700);
    await act();
    const said = await running;
    check(!said.ok && said.text.match(part), `mid-transfer, ${what}: the call stops`, said.text);
    await settings({ enabled: false });
    await settings({ enabled: true });
    await sleep(2500);
    check((await got()).length === 0, `and the page got nothing (${what})`);
    await cdp('Target.closeTarget', { targetId: tab.targetId });
    tab = await agentTab(listed.url);
    if (what === 'the folder is turned off') { await choose('~/Uploads'); await press('files-yes'); }
  }
  await reload();
  const first = send('slow.bin');
  await sleep(500);
  const second = await send('note.txt');
  const whole = await first;
  check(whole.ok && second.ok && (await got()).map((x) => x.name).join() === 'slow.bin,note.txt', 'a second upload waits for the first, and both arrive', `${whole.text} ${second.text}`);

  const doomed = await agentTab(listed.url);
  const closing = send('slow.bin', '#f', doomed);
  await sleep(700);
  await cdp('Target.closeTarget', { targetId: doomed.targetId });
  check(!(await closing).ok, 'mid-transfer, the tab is closed: the call ends');
  await reload();
  const after = await send('note.txt');
  check(after.ok && (await got())[0]?.sha === sha(note), 'and the next upload still works', after.text);

  const raw = (message) => new Promise((ok) => {
    const client = net.connect(env.BWORK_BRIDGE, () => client.write(`${JSON.stringify({ protocol: 1, ...message })}\n`));
    let heard = '';
    client.on('data', (d) => { heard += d; if (heard.includes('\n')) { client.end(); ok(heard); } });
    setTimeout(() => { client.end(); ok(heard || 'no answer'); }, 4000);
  });
  const was = await stored();
  const tries = [
    await raw({ id: 1, file: 'check', path: home }),
    await raw({ id: 2, file: 'open', folder: home, name: 'secret.txt', dev: '0', inode: '0' }),
    await raw({ id: 3, file: 'chunk' }),
    await raw({ id: 4, tool: 'folder', args: { path: home } }),
    await raw({ id: 5, tool: 'tab_upload', args: { tab: tab.id, target: '#f', file: 'secret.txt', folder: home, upload: { path: home } } }),
  ];
  check(tries.every((t) => t.includes('"error"') && !t.includes('SECRET') && !t.includes(Buffer.from('SECRET-OUTSIDE').toString('base64'))) && (await stored()) === was && (await got()).length === 0, 'a program on the socket can set no folder, ask for no piece and see no byte', tries.join(' | '));
  const listedNow = (await call('tabs_list')).text;
  check(!listedNow.includes(folder) && !off.text.includes(folder) && !missing.includes(folder), 'and the folder is in no answer', listedNow);

  await press('files');
  check((await stored()) === 'null' && (await text('files-state')).startsWith('None'), 'one press turns it off', await text('files-state'));
  const gone = await send('note.txt');
  check(gone.text.includes('uploading is off'), 'and nothing more is sent', gone.text);
} finally {
  ws?.close();
  browser.kill();
  await new Promise((ok) => (browser.exitCode === null ? browser.once('exit', ok) : ok()));
  listed.server.close();
  other.server.close();
  rmSync(work, { recursive: true, force: true, maxRetries: 10 });
}
console.log(failures ? `${failures} FAILED` : 'all passed');
process.exit(failures ? 1 : 0);
