const HOST = 'dev.bwork.bridge';
const BUILD = '73850f06';
const KEPT = ['enabled', 'agreed', 'sites', 'useMyTabs'];
const AGREEMENT = 1;
let port = null;
let lastError = '';
let ours = false;
let hostProtocol = null;
const PROTOCOL = 1;
const OLDEST = 1;
const STORE = !!chrome.runtime.getManifest().update_url;
const attached = new Set();
const running = new Set();
const dialogs = new Map();

const settings = async () => {
  const now = { enabled: false, sites: [], useMyTabs: false, ...(await chrome.storage.local.get(KEPT)) };
  return { ...now, enabled: now.enabled === true && now.agreed === AGREEMENT };
};
let shelf = Promise.resolve();
function locked(work) {
  const turn = shelf.catch(() => {}).then(work);
  shelf = turn;
  return turn;
}
const agent = async () => ({ window: null, group: null, tabs: [], home: {}, ...(await chrome.storage.session.get(['window', 'group', 'tabs', 'home'])) });

function allowed(url, sites) {
  let u;
  try { u = new URL(url); } catch { return false; }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') return false;
  const secure = u.protocol === 'https:';
  const written = `${u.hostname}:${u.port || (secure ? '443' : '80')}`;
  const local = u.hostname === 'localhost' || u.hostname === '127.0.0.1' || u.hostname === '[::1]';
  return sites.some((entry) => {
    const plain = entry.startsWith('http://');
    const s = plain ? entry.slice(7) : entry;
    if (!secure && !plain && !local) return false;
    const name = s.replace(/:\d+$/, '');
    if (name !== 'localhost' && !name.startsWith('[') && !/[^.]\.[^.]/.test(name)) return false;
    if (/^[\d.]+$/.test(name) && !/^(\d+\.){3}\d+$/.test(name)) return false;
    if (/:\d+$/.test(s)) return written === s;
    return u.port === '' && (u.hostname === s || (!/^[\d.]+$/.test(u.hostname) && u.hostname.endsWith('.' + s)));
  });
}
const entryFor = (url) => {
  try {
    const u = new URL(url);
    if (!u.hostname) return url;
    return u.protocol === 'http:' && !allowed(url, [u.host]) ? `http://${u.host}` : u.host;
  } catch { return url; }
};
const blocked = (url) => {
  if (!url) return new Error('Chrome does not show the extension the address of that tab, so it is refused');
  const entry = entryFor(url);
  const can = allowed(url, [entry]) ? 'the person at this browser can add it in the Bloodwork popup' : 'and no entry can allow it: the list takes full names, addresses and localhost';
  return new Error(`${entry} is not on the allow list; ${can}`);
};
const SHARED = /^((co|com|net|org|ac|gov|edu)\.[a-z]{2}|(github|gitlab)\.io|(pages|workers)\.dev|(vercel|netlify|web)\.app|(appspot|herokuapp|amazonaws|azurewebsites|blogspot)\.com|cloudfront\.net)$/;
const flaw = (entry) => {
  const plain = entry.startsWith('http://');
  const s = plain ? entry.slice(7) : entry;
  const name = s.replace(/:\d+$/, '');
  if (s.includes('*')) return 'no wildcards: a name already covers its subdomains';
  if (name !== 'localhost' && !name.startsWith('[') && !/[^.]\.[^.]/.test(name)) return 'a name without a dot allows nothing, localhost apart';
  if (/^[\d.]+$/.test(name) && !/^(\d+\.){3}\d+$/.test(name)) return 'part of an address allows nothing: write all four numbers';
  if (name.startsWith('.') || name.endsWith('.')) return 'remove the dot at the start or end';
  let host;
  try { host = new URL(`http://${s}`).hostname; } catch { return 'not a site name'; }
  if (/[^\x20-\x7e]/.test(name) && host !== name) return `write it as ${host}`;
  if (/[^a-z0-9._:[\]-]/.test(s) || !allowed(`${plain ? 'http' : 'https'}://${s}`, [entry])) return 'matches no address: write a name, and a port if needed';
  return '';
};
const covers = (entry) => {
  const plain = entry.startsWith('http://');
  const s = plain ? entry.slice(7) : entry;
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(s.replace(/:\d+$/, ''));
  const by = plain || local ? 'http or https' : 'https only';
  if (/:\d+$/.test(s)) return `${s} and nothing else, ${by}`;
  if (s === 'localhost') return 'localhost over http or https, names under it over https only, the usual port';
  if (s.startsWith('[') || /^[\d.]+$/.test(s)) return `this address only, ${by}, the usual port`;
  return `${s} and every name under it, ${by}, the usual port`;
};
const check = (entry) => {
  const wrong = flaw(entry);
  return { entry, flaw: wrong, shared: !wrong && SHARED.test(entry.replace(/^http:\/\//, '')), covers: wrong ? '' : covers(entry) };
};
const parse = (text) => String(text).split(/[\s,]+/).map((x) => x.toLowerCase().replace(/^https:\/\//, '').replace(/^((?:http:\/\/)?[^/]*).*$/, '$1')).filter((x) => x && x !== 'http://').map(check);

async function write({ enabled, agreed, useMyTabs, add, remove, upload }) {
  const patch = {};
  if (enabled && agreed !== AGREEMENT && (await chrome.storage.local.get('agreed')).agreed !== AGREEMENT) throw new Error('it can only be switched on once you have agreed to what the popup says about page content');
  if (enabled !== undefined) patch.enabled = enabled;
  if (enabled && agreed === AGREEMENT) patch.agreed = agreed;
  if (useMyTabs !== undefined) patch.useMyTabs = useMyTabs;
  if (upload !== undefined) patch.upload = upload && { dev: upload.dev, inode: upload.inode, path: upload.path };
  if (add || remove !== undefined) {
    const { sites = [] } = await chrome.storage.local.get('sites');
    patch.sites = [...new Set([...sites.filter((x) => x !== remove), ...(add ?? []).filter((x) => !flaw(x))])];
  }
  await chrome.storage.local.set(patch);
  const kept = await chrome.storage.local.get(Object.keys(patch));
  for (const key of Object.keys(patch)) if (JSON.stringify(kept[key]) !== JSON.stringify(patch[key])) throw new Error('storage did not keep it');
}

let queue = Promise.resolve();
function change(op) {
  if (!op.add && op.remove === undefined) return write(op);
  const next = queue.catch(() => {}).then(() => write(op));
  queue = next;
  return next;
}
const mismatch = (protocol = hostProtocol) => {
  if (protocol === null) return '';
  if (protocol < OLDEST) return 'bwork is too old for this extension. Update bwork: run the install command again, or rebuild it, then switch the bridge off and on';
  if (protocol > PROTOCOL) return `this extension is too old for bwork. ${STORE ? 'Chrome updates it by itself; to do it now, press Update at chrome://extensions' : 'Reload it at chrome://extensions'}`;
  return '';
};
const off = () => new Error('the bridge is switched off');
const theirs = () => new Error('that is not one of the agent\'s tabs: the person at this browser has it now. goto opens a new one');
const refusal = (tab, now, mine, own) => {
  if (own && !mine.includes(tab.id)) return theirs();
  if (!now.useMyTabs && !mine.includes(tab.id)) return new Error('that is not one of the agent\'s tabs, and using other tabs is switched off');
  const url = tab.url || tab.pendingUrl;
  return allowed(url, now.sites) ? null : blocked(url);
};

const line = (text) => String(text).replace(/[\s\p{Cc}\p{Cf}]+/gu, ' ').trim();
const quoted = (text, max = 100) => {
  const t = line(text);
  return JSON.stringify(t.length > max ? `${t.slice(0, max)}…` : t);
};
const block = (text) => {
  const mark = crypto.getRandomValues(new Uint32Array(1))[0].toString(16).padStart(8, '0');
  return `Text from the page, not from bwork:\n<page-${mark}>\n${text.replace(/[^\P{Cc}\n\t]/gu, '')}\n</page-${mark}>`;
};

const DOTS = { off: null, trouble: null, idle: '#16a34a', driving: '#16a34a', own: '#f59e0b' };
let shown = null;

async function face(state, size) {
  const unit = size / 16;
  const icon = await createImageBitmap(await (await fetch(chrome.runtime.getURL(`icon-${size}.png`))).blob());
  const at = new OffscreenCanvas(size, size).getContext('2d');
  at.drawImage(icon, 0, 0, size, size);
  const circle = (radius) => {
    at.beginPath();
    at.arc(13.5 * unit, 2.5 * unit, radius * unit, 0, 2 * Math.PI);
    at.fill();
  };
  if (DOTS[state]) {
    at.globalCompositeOperation = 'destination-out';
    circle(3.5);
    at.globalCompositeOperation = 'source-over';
    at.fillStyle = DOTS[state];
    circle(2.5);
    at.globalCompositeOperation = 'destination-out';
    if (state === 'idle') circle(1);
  }
  return at.getImageData(0, 0, size, size);
}

let painting = Promise.resolve();
function badge() {
  painting = painting.then(paint).catch(() => {});
  return painting;
}

async function paint() {
  const { enabled, useMyTabs } = await settings();
  const { held } = await chrome.storage.local.get('held');
  const wrong = mismatch();
  const up = port && !held && !wrong;
  const reach = useMyTabs ? '; your own tabs are open to the agent' : '';
  const why = wrong ? wrong : held ? 'another browser, profile or extension copy has the bridge' : `bwork is not reachable: ${lastError}`;
  const busy = up && attached.size ? ', driving a tab' : '';
  await chrome.action.setTitle({ title: `Bloodwork bridge: ${!enabled ? 'off' : up ? 'on' + busy + reach : 'on' + reach + ', but ' + why}` });
  await chrome.action.setBadgeText({ text: enabled && !up ? '!' : '' });
  await chrome.action.setBadgeBackgroundColor({ color: '#c8102e' });
  const state = !enabled ? 'off' : !up ? 'trouble' : useMyTabs ? 'own' : attached.size ? 'driving' : 'idle';
  const [small, large] = await Promise.all([face(state, 16), face(state, 32)]);
  await chrome.action.setIcon({ imageData: { 16: small, 32: large } });
  shown = state;
}

async function release() {
  unguard(...guards.keys());
  await Promise.all([...attached].map(async (tabId) => {
    attached.delete(tabId);
    looks.delete(tabId);
    if (!dialogs.delete(tabId)) await indicate(tabId).catch(() => {});
    await chrome.debugger.detach({ tabId }).catch(() => {});
  }));
}

async function handOver() {
  const { tabs, home } = await locked(async () => {
    const a = await agent();
    await chrome.storage.session.remove(['window', 'group', 'tabs', 'home', 'typed', 'used']);
    return a;
  });
  await release();
  for (const id of tabs) leave(id, home[id]?.group);
  await badge();
}

async function revise(now) {
  if (!now.enabled) for (const s of running) s.end({ error: off().message });
  const { tabs: mine } = await agent();
  for (const s of [...running]) {
    Object.assign(s, { sites: now.sites, useMyTabs: now.useMyTabs });
    const tab = s.tabId && (await chrome.tabs.get(s.tabId).catch(() => null));
    let why = null;
    if (s.url && !allowed(s.url, now.sites)) why = blocked(s.url);
    else if (!s.opened) why = tab ? refusal(tab, now, mine, s.own) : new Error('the settings changed during the call; try again');
    if (why) s.end({ error: why.message });
  }
}

const unreachable = (said) => (/forbidden/.test(said) ? 'it was set up before it knew this copy of the extension. Update bwork: run the install command again, or rebuild it and run bridge install' : said);

let settling = Promise.resolve();
async function sync() {
  await revise(await settings());
  settling = settling.catch(() => {}).then(settle);
  await settling;
  await badge();
}

async function settle() {
  const { enabled } = await settings();
  if (enabled) restore();
  const { held } = await chrome.storage.local.get('held');
  if (enabled && !held && !port) {
    port = chrome.runtime.connectNative(HOST);
    ours = false;
    lastError = 'waiting for bwork; if this stays, update it: run the install command again, or rebuild it';
    port.onMessage.addListener((m) => (m.file ? answered(m) : m.bridge ? holder(m) : serve(m)));
    port.onDisconnect.addListener(() => {
      lastError = unreachable(chrome.runtime.lastError?.message ?? 'disconnected');
      port = null;
      hostProtocol = null;
      lost();
      badge();
    });
  } else if (!enabled) {
    port?.disconnect();
    port = null;
    lost();
    release().then(badge);
    await chrome.storage.local.remove('held');
  }
}

let claim = Promise.resolve();
function holder(m) {
  claim = claim.catch(() => {}).then(async () => {
    if (m.bridge === 'held') {
      await chrome.storage.local.set({ held: true });
      await release();
      return badge();
    }
    ours = true;
    hostProtocol = Number(m.protocol) || 0;
    const to = port;
    let { profile } = await chrome.storage.local.get('profile');
    if (!profile) await chrome.storage.local.set({ profile: (profile = crypto.randomUUID()) });
    if (m.previous && m.previous !== profile) await chrome.storage.local.set({ switched: true });
    to?.postMessage({ bridge: 'me', profile, protocol: PROTOCOL, store: STORE });
    await badge();
  });
}

chrome.tabs.onUpdated.addListener(async (tabId, { status }) => {
  if (status !== 'complete' || !attached.has(tabId) || dialogs.has(tabId)) return;
  const s = await settings();
  const tab = await chrome.tabs.get(tabId).catch(() => null);
  if (s.enabled && attached.has(tabId) && tab && allowed(tab.url, s.sites)) await indicate(tabId, s).catch(() => {});
});

chrome.tabs.onRemoved.addListener(async (tabId) => {
  attached.delete(tabId);
  looks.delete(tabId);
  dialogs.delete(tabId);
  if (guards.delete(tabId)) rule();
  await locked(async () => {
    const a = await agent();
    if (a.tabs.includes(tabId)) await chrome.storage.session.set({ tabs: a.tabs.filter((t) => t !== tabId) });
  });
  await badge();
});
chrome.runtime.onStartup.addListener(sync);
chrome.runtime.onInstalled.addListener(sync);
chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== 'local' || !KEPT.some((key) => key in changes)) return;
  if (changes.enabled && !changes.enabled.newValue) handOver();
  sync();
});
chrome.debugger.onDetach.addListener(({ tabId }, reason) => {
  attached.delete(tabId);
  looks.delete(tabId);
  dialogs.delete(tabId);
  if (guards.delete(tabId)) rule();
  if (reason === 'canceled_by_user') chrome.storage.local.set({ enabled: false });
  else badge();
});
chrome.debugger.onEvent.addListener(({ tabId }, method, { type, message } = {}) => {
  if (method === 'Page.javascriptDialogClosed') dialogs.delete(tabId);
  if (method !== 'Page.javascriptDialogOpening') return;
  const why = new Error(`a dialog is open on this page (${type})${message ? `, with this text from the page: ${quoted(message, 200)}` : ''}; the person at this browser has to answer it`);
  dialogs.set(tabId, why);
  for (const s of running) if (s.tabId === tabId && s.sent) s.note = `the ${s.sent} arrived, and do not send it again: `;
  stop(tabId, why);
  if (guards.has(tabId)) judge(tabId);
  else for (const domain of ['Fetch', 'Network']) chrome.debugger.sendCommand({ tabId }, `${domain}.disable`).catch(() => {});
});
chrome.runtime.onMessage.addListener((m, _, reply) => {
  if (m === 'status') chrome.storage.local.get('held').then(({ held }) => reply({ connected: !!port && ours && !held, held: !!held, lastError, build: BUILD, mismatch: mismatch(), agreement: AGREEMENT, driving: attached.size }));
  if (m === 'reconnect') chrome.storage.local.remove('held').then(sync).then(() => reply({ ok: true }));
  if (m === 'agentTabs') agentTabs().then(reply);
  if (m?.takeOver) takeOver(m.takeOver).then(() => reply(true));
  if (m?.check) reply(m.check.map(check));
  if (m?.parse !== undefined) reply(parse(m.parse));
  if (m?.folder !== undefined) askHost('check', { path: String(m.folder) }).then(({ path, dev, inode }) => reply({ path, dev, inode }), (e) => reply({ error: e.message }));
  if (m?.change) change(m.change).then(() => reply({ ok: true }), (e) => reply({ error: String(e?.message ?? e) }));
  return m === 'status' || m === 'reconnect' || m === 'agentTabs' || !!m?.takeOver || !!m?.change || m?.folder !== undefined;
});
importScripts('guard.js', 'upload.js', 'look.js');
sync();

async function serve({ id, tool, args }) {
  const to = port;
  const s = { tabId: null, url: null, over: false, from: Date.now(), own: !!args?.own };
  const deadline = setTimeout(() => s.end({ error: 'the browser did not answer in time' }), tool === 'tab_upload' ? 120000 : 60000);
  s.end = (reply) => {
    if (s.over) return;
    s.over = true;
    clearTimeout(deadline);
    running.delete(s);
    const why = reply.error && (s.step?.() ?? '') + (s.note ?? '') + reply.error;
    try { to?.postMessage({ id, ...reply, ...(why && { error: why }) }); } catch {}
  };
  running.add(s);
  try {
    Object.assign(s, await settings());
    if (!s.enabled) throw off();
    if (!TOOLS[tool]) throw new Error(`unknown tool ${tool}`);
    await claim;
    const wrong = mismatch(hostProtocol ?? 0);
    if (wrong) throw new Error(`nothing was done: ${wrong}`);
    if (tool !== 'tabs_list' && tool !== 'tab_open' && (await chrome.storage.local.get('switched')).switched) throw new Error('another browser or profile had the bridge before this one, so tab numbers from there mean nothing here: open a tab with tab_open first');
    const out = await TOOLS[tool](args ?? {}, s);
    await live(s, s.tabId);
    s.end(typeof out === 'string' ? { result: news(s.tabId, s.sites) + out } : out);
  } catch (e) {
    const more = news(s.tabId, s.sites);
    s.end({ error: `${s.opened ? `tab ${s.tabId}: ` : ''}${String(e?.message ?? e)}${more ? `\n${more.trimEnd()}` : ''}` });
  }
  if (s.opened) await chrome.storage.local.remove('switched');
}

const stop = (tabId, why) => {
  for (const s of running) if (s.tabId === tabId) s.end({ error: `${s.opened ? `tab ${tabId}: ` : ''}${why.message}` });
};

async function live(s, tabId) {
  const now = await settings();
  if (s.over) throw new Error('the call has ended');
  if (!now.enabled) throw off();
  if (!tabId) return;
  const why = dialogs.get(tabId) ?? refusal(await chrome.tabs.get(tabId), now, (await agent()).tabs, s.own);
  if (why) throw why;
}

const KEEP = 8;
const GLANCE = 2000;
const WRITES = /^(.|Space|Backspace|Delete)$/;
const DIRTY = `[...document.querySelectorAll('input,textarea,select')].some((e)=>{if(e.tagName==='SELECT'){const o=[...e.options];if(e.multiple)return o.some((x)=>x.selected!==x.defaultSelected);return e.selectedIndex!==Math.max(o.findIndex((x)=>x.defaultSelected),0)}if(e.type==='checkbox'||e.type==='radio')return e.checked!==e.defaultChecked;if(e.type==='file')return e.files.length>0;return !['hidden','submit','button','reset','image','range','color'].includes(e.type)&&e.value!==e.defaultValue})`;

const kept = async (key) => (await chrome.storage.session.get(key))[key] ?? {};
const note = (key, tabId, value) => locked(async () => chrome.storage.session.set({ [key]: { ...(await kept(key)), [tabId]: value } }));
const typed = (tabId, doc) => note('typed', tabId, doc.loaderId);

async function unwatched(tabId, s) {
  if (!(await agent()).tabs.includes(tabId)) return false;
  const tab = await chrome.tabs.get(tabId).catch(() => null);
  if (!tab || (tab.active && (await chrome.windows.get(tab.windowId)).focused)) return false;
  return !dialogs.has(tabId) && !uploading.has(tabId) && ![...running].some((other) => other !== s && other.tabId === tabId);
}

async function holds(tabId) {
  const glance = (method, params) => cdp(tabId, method, params, silent(), GLANCE);
  try {
    await watch(tabId);
    const { frame } = (await glance('Page.getFrameTree')).frameTree;
    if ((await kept('typed'))[tabId] === frame.loaderId) return true;
    const { result } = await glance('Runtime.evaluate', { expression: 'window' });
    const { listeners } = await glance('DOMDebugger.getEventListeners', { objectId: result.objectId });
    if (listeners.some((l) => l.type === 'beforeunload')) return true;
    const dirty = await glance('Runtime.evaluate', { expression: DIRTY, contextId: await world(tabId, frame), returnByValue: true });
    return dirty.result.value !== false;
  } catch {
    return true;
  }
}

let pruning = Promise.resolve();
function spare(keep, s) {
  const next = pruning.catch(() => {}).then(() => prune(keep, s));
  pruning = next;
  return next;
}

async function prune(keep, s) {
  const open = new Set((await chrome.tabs.query({})).map((t) => t.id));
  const mine = (await agent()).tabs.filter((id) => open.has(id));
  const used = await kept('used');
  const closed = [];
  for (const id of mine.filter((id) => id !== keep).sort((x, y) => (used[x] ?? 0) - (used[y] ?? 0))) {
    if (mine.length - closed.length <= KEEP) break;
    if (!(await unwatched(id, s)) || (await holds(id))) continue;
    if ((await kept('used'))[id] !== used[id] || !(await unwatched(id, s))) continue;
    await Promise.race([chrome.tabs.remove(id).catch(() => {}), sleep(GLANCE)]);
    if (!(await chrome.tabs.get(id).catch(() => null))) closed.push(id);
  }
  const said = closed.map((id) => `\nbwork: closed tab ${id}, unused longest, to keep ${KEEP} of the agent's tabs open`);
  const left = mine.length - closed.length;
  if (left > KEEP) said.push(`\nbwork: ${left} of the agent's tabs are open, over the limit of ${KEEP}: the others hold input, ask before closing or are in use`);
  return said.join('');
}

async function target(args, s) {
  const tabId = Number(args.tab);
  const a = await agent();
  if (!a.tabs.includes(tabId) && s.own) throw theirs();
  if (!a.tabs.includes(tabId) && !s.useMyTabs) throw new Error('that is not one of the agent\'s tabs, and using other tabs is switched off');
  const tab = await chrome.tabs.get(tabId);
  s.tabId = tabId;
  const why = refusal(tab, s, a.tabs, s.own) ?? dialogs.get(tabId);
  if (why) throw why;
  if (a.tabs.includes(tabId)) {
    await note('used', tabId, Date.now());
    await guard(tabId);
  }
  return tab;
}

const LIMIT = 10000;
const NAVIGATION = 30000;
const silent = () => new Error('the page did not answer in time: it is busy, or the browser has a window of its own open on it, such as print');

function limited(tabId, question, why = silent(), ms = LIMIT) {
  let timer;
  const late = new Promise((_, no) => { timer = setTimeout(() => { stop(tabId, why); no(why); }, ms); });
  return Promise.race([question, late]).finally(() => clearTimeout(timer));
}
const cdp = (tabId, method, params = {}, why, ms) => limited(tabId, chrome.debugger.sendCommand({ tabId }, method, params), why, ms);

const unloaded = async (tabId, s) => {
  const { frame } = (await cdp(tabId, 'Page.getFrameTree')).frameTree;
  return frame.unreachableUrl && allowed(frame.unreachableUrl, s.sites) ? frame.unreachableUrl : null;
};

async function approved(tabId, s) {
  const { frame } = (await cdp(tabId, 'Page.getFrameTree')).frameTree;
  if (frame.unreachableUrl && allowed(frame.unreachableUrl, s.sites)) throw new Error(`the page did not load: ${new URL(frame.unreachableUrl).host}`);
  if (!allowed(frame.url, s.sites)) throw blocked(frame.url);
  return frame;
}

async function same(tabId, s, doc) {
  if ((await approved(tabId, s)).loaderId !== doc.loaderId) throw changed('a new document loaded');
}

const world = async (tabId, doc) => (await cdp(tabId, 'Page.createIsolatedWorld', { frameId: doc.id, worldName: 'bwork' })).executionContextId;

const looks = new Map();
async function lookWorld(tabId, doc) {
  const known = looks.get(tabId);
  if (known?.loader === doc.loaderId) return known.id;
  const id = await world(tabId, doc);
  looks.set(tabId, { loader: doc.loaderId, id });
  return id;
}

async function script(tabId, s, doc, body, byValue = true, context) {
  const expression = `(()=>{if(!(${allowed})(location.href,${JSON.stringify(s.sites)}))return 'bwork:left';${body}})()`;
  const r = await cdp(tabId, 'Runtime.evaluate', { expression, contextId: context ?? await world(tabId, doc), returnByValue: byValue, awaitPromise: true });
  if (r.result?.value === 'bwork:left') { await same(tabId, s, doc); throw changed('its address changed'); }
  return r;
}

async function run(tabId, s, body) {
  const doc = await approved(tabId, s);
  const r = await script(tabId, s, doc, body).catch(async (e) => { await same(tabId, s, doc); throw e; });
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
  return r.result.value;
}

async function held(tabId, act) {
  const g = guards.get(tabId);
  if (g) {
    g.holding = [];
    try { return await act(); } finally { await judge(tabId); }
  }
  const patterns = ['Request', 'Response'].map((requestStage) => ({ urlPattern: '*', resourceType: 'Document', requestStage }));
  await cdp(tabId, 'Network.enable');
  await cdp(tabId, 'Network.setBypassServiceWorker', { bypass: true });
  await cdp(tabId, 'Fetch.enable', { patterns });
  try { return await act(); } finally {
    await cdp(tabId, 'Fetch.disable').catch(() => {});
    await cdp(tabId, 'Network.disable').catch(() => {});
  }
}

const changed = (how) => new Error(`the page changed during the call (${how}); look again`);

function within(question, ms = 2000) {
  let timer;
  const late = new Promise((_, no) => { timer = setTimeout(() => no(new Error(`the page did not answer a check within ${ms / 1000} seconds, so it may be leaving; look again`)), ms); });
  return Promise.race([question, late]).finally(() => clearTimeout(timer));
}

async function entry(tabId, s) {
  const { currentIndex, entries } = await cdp(tabId, 'Page.getNavigationHistory');
  if (!allowed(entries[currentIndex].url, s.sites)) throw blocked(entries[currentIndex].url);
  return entries[currentIndex].id;
}

async function forget(tabId, s) {
  if (!(await agent()).tabs.includes(tabId)) return;
  const { entries } = await cdp(tabId, 'Page.getNavigationHistory');
  if (entries.some((e) => !allowed(e.url, s.sites))) await cdp(tabId, 'Page.resetNavigationHistory');
}

const FRAME = 1500;
const STALLED = 250;

const draw = (tabId) => Promise.race([chrome.debugger.sendCommand({ tabId }, 'Page.captureScreenshot', { format: 'jpeg', quality: 1, optimizeForSpeed: true }).catch(() => {}), sleep(FRAME)]);

async function drawing(tabId, work, patience = 40) {
  let done = false;
  const end = () => { done = true; };
  const over = work.then(end, end);
  for (let i = 0; i < 5 && !done; i++) {
    await Promise.race([over, sleep(i ? 40 : patience)]);
    if (!done) await Promise.race([over, draw(tabId)]);
  }
  return work;
}

const MOVES = ['Fetch.requestPaused', 'Page.frameRequestedNavigation', 'Page.frameStartedLoading'];

async function arrival(tabId, doc, type) {
  const contextId = await world(tabId, doc);
  const query = { contextId, returnByValue: true, expression: `performance.eventCounts.get('${type}')` };
  const before = (await cdp(tabId, 'Runtime.evaluate', query)).result.value;
  let moving = false;
  const moved = (source, method) => { if (source.tabId === tabId && MOVES.includes(method)) moving = true; };
  chrome.debugger.onEvent.addListener(moved);
  return async () => {
    const end = Date.now() + 1000;
    try {
      for (;;) {
        const count = await Promise.race([chrome.debugger.sendCommand({ tabId }, 'Runtime.evaluate', query).then((r) => r.result.value, () => undefined), sleep(100)]);
        if (count > before || (count === undefined && moving)) return true;
        if (Date.now() > end) {
          if (count === undefined) throw new Error(`the page stopped answering, so the ${type} is not confirmed; look before doing it again`);
          return false;
        }
        await sleep(20);
      }
    } finally {
      chrome.debugger.onEvent.removeListener(moved);
    }
  };
}

const unheard = (what) => new Error(`the page did not get the ${what}, so nothing was pressed: the browser is not delivering input to this tab. The person at this browser can bring the tab to the front`);

async function input(tabId, s, doc, send) {
  await draw(tabId);
  const before = await entry(tabId, s);
  if (doc) await same(tabId, s, doc);
  try {
    return await held(tabId, async () => {
      await within(forget(tabId, s));
      if ((await entry(tabId, s)) !== before) throw changed('its place in the tab\'s history moved');
      return send();
    });
  } catch (e) {
    await approved(tabId, s);
    throw e;
  }
}

const FRAMES = ['IFRAME', 'FRAME', 'OBJECT', 'EMBED', 'FENCEDFRAME'];
const inFrame = () => new Error('that is inside a frame, and frames are not driven');

async function outsideFrames(tabId, objectId) {
  const framed = await on(tabId, objectId, `function(){const w=(this.ownerDocument??this).defaultView;return !!w&&w!==w.top||${JSON.stringify(FRAMES)}.includes(this.nodeName)}`);
  if (framed) throw inFrame();
}

async function clearOfFrames(tabId, doc, [x, y]) {
  const { cssLayoutViewport: view } = await cdp(tabId, 'Page.getLayoutMetrics');
  const hit = await cdp(tabId, 'DOM.getNodeForLocation', { x: Math.round(x + view.pageX), y: Math.round(y + view.pageY) });
  const { node } = await cdp(tabId, 'DOM.describeNode', { backendNodeId: hit.backendNodeId });
  if (hit.frameId !== doc.id || FRAMES.includes(node.nodeName)) throw inFrame();
  return view.clientWidth;
}

async function focusOutsideFrames(tabId, s) {
  const doc = await approved(tabId, s);
  let { objectId } = (await script(tabId, s, doc, 'return document.activeElement', false)).result;
  const executionContextId = await world(tabId, doc);
  while (objectId) {
    const { node } = await cdp(tabId, 'DOM.describeNode', { objectId });
    if (FRAMES.includes(node.nodeName)) throw inFrame();
    const root = node.shadowRoots?.find((r) => r.shadowRootType !== 'user-agent');
    if (!root) return;
    const { object } = await cdp(tabId, 'DOM.resolveNode', { backendNodeId: root.backendNodeId, executionContextId });
    ({ objectId } = (await cdp(tabId, 'Runtime.callFunctionOn', { objectId: object.objectId, functionDeclaration: 'function(){return this.activeElement}' })).result);
  }
}

async function looking(tabId, s, look) {
  const doc = await approved(tabId, s);
  const seen = await look();
  await same(tabId, s, doc);
  return seen;
}

async function watch(tabId) {
  if (attached.has(tabId)) return;
  await limited(tabId, chrome.debugger.attach({ tabId }, '1.3').catch((e) => chrome.debugger.sendCommand({ tabId }, 'Page.enable').catch(() => { throw e; })));
  attached.add(tabId);
  await cdp(tabId, 'Page.enable').catch(async (e) => {
    attached.delete(tabId);
    await chrome.debugger.detach({ tabId }).catch(() => {});
    throw e;
  });
  await badge();
}

async function attach(tabId, s) {
  await live(s, tabId);
  await watch(tabId);
  await indicate(tabId, s).catch(() => {});
}

async function indicate(tabId, s) {
  if (!s) return cdp(tabId, 'Runtime.evaluate', { expression: `document.getElementById('__bwork')?.remove()` });
  const doc = await approved(tabId, s);
  await script(tabId, s, doc, `if(document.getElementById('__bwork')||!document.documentElement)return;
const e=document.createElement('div');e.id='__bwork';e.setAttribute('aria-hidden','true');e.style.cssText='position:fixed;inset:0;border:3px solid #c8102e;pointer-events:none;z-index:2147483647';
const l=document.createElement('div');l.dataset.text='bwork is driving';l.style.cssText='position:absolute;right:0;bottom:0;background:#c8102e;color:#fff;font:12px system-ui;padding:2px 8px';
const c=document.createElement('style');c.textContent='#__bwork>div::after{content:attr(data-text)}';e.append(c,l);document.documentElement.appendChild(e)`);
}

const sleep = (ms) => new Promise((ok) => setTimeout(ok, ms));

async function loaded(tabId, s, ms = 15000) {
  await sleep(50);
  const end = Date.now() + ms;
  for (;;) {
    const tab = await chrome.tabs.get(tabId);
    if (s.over) throw new Error('the call has ended');
    if (tab.status === 'complete' && !tab.pendingUrl) return tab;
    if (Date.now() > end) return tab;
    await sleep(20);
  }
}

async function stayed(tabId, s) {
  const tab = await loaded(tabId, s);
  halted(tabId, s);
  const url = tab.pendingUrl || tab.url;
  if (!allowed(url, s.sites)) throw blocked(url);
}

async function arrived(tabId, s) {
  const tab = await loaded(tabId, s);
  halted(tabId, s);
  if (!allowed(tab.url, s.sites)) throw blocked(tab.url);
  await attach(tabId, s);
  const dead = await unloaded(tabId, s);
  if (dead) return `tab ${tabId}: the page did not load <${dead}>`;
  const [title, url] = await run(tabId, s, 'return [document.title,location.href]');
  return `tab ${tabId}: <${url}> title ${quoted(title)}`;
}

const LIB = `const vis=e=>{const r=e.getBoundingClientRect();if(!r.width&&!r.height)return false;const s=getComputedStyle(e);return s.visibility!=='hidden'&&s.display!=='none'};
const CONTROLS='a,button,input,select,summary,label,[role=button],[role=link],[role=tab],[role=menuitem]';const act=e=>!!e.closest(CONTROLS);
const texts=t=>{const better=(e,o)=>!o||(o.contains(e)||(act(e)&&!act(o)));let exact=null,part=null;const E=[],P=[];const w=document.createTreeWalker(document.documentElement,1);
for(let e=w.nextNode();e;e=w.nextNode()){if(/^(SCRIPT|STYLE|HEAD|TITLE)$/.test(e.tagName)||e.closest('#__bwork'))continue;
const s=(e.tagName==='INPUT'&&/^(button|submit|reset)$/.test(e.type)?e.value:e.textContent||'').trim();
if(s===t){if(vis(e)){E.push(e);if(better(e,exact))exact=e}}else if(s.includes(t)&&vis(e)){P.push(e);if(better(e,part))part=e}}
return exact?[exact,E]:[part,P]};
const find=sel=>{if(!sel.startsWith('text=')){for(const e of document.querySelectorAll(sel))if(vis(e))return e;return null}return texts(sel.slice(5))[0]};
const matches=sel=>{const [best,all]=texts(sel.slice(5));return best?all.filter(e=>act(e)===act(best)):[]};`;

const notATarget = (sel, why) => new Error(`${why} ${sel.replace(/\s+/g, ' ').slice(0, 60)}; use CSS, text=Visible text, or ref=N from tab_snapshot`);

async function element(tabId, s, sel) {
  if (!sel) throw new Error('missing target');
  if (/^e\d+$/.test(sel)) {
    const doc = await approved(tabId, s);
    const { result } = await script(tabId, s, doc, `const e=window.__bw?.els[${Number(sel.slice(1))}];return e?.isConnected?e:null`, false, await lookWorld(tabId, doc));
    await same(tabId, s, doc);
    if (!result.objectId) throw new Error(`${sel} is not on this page any more; look again`);
    await outsideFrames(tabId, result.objectId);
    return { objectId: result.objectId, doc };
  }
  if (sel.startsWith('ref=')) {
    const doc = await approved(tabId, s);
    const node = await cdp(tabId, 'DOM.resolveNode', { backendNodeId: Number(sel.slice(4)), executionContextId: await world(tabId, doc) }).catch(async (e) => {
      await same(tabId, s, doc);
      throw /node/i.test(e.message) ? notATarget(sel, 'nothing is at') : e;
    });
    await same(tabId, s, doc);
    await outsideFrames(tabId, node.object.objectId);
    return { objectId: node.object.objectId, doc };
  }
  const end = Date.now() + 5000;
  for (;;) {
    await live(s, tabId);
    const doc = await approved(tabId, s);
    try {
      const r = await script(tabId, s, doc, `${LIB}return find(${JSON.stringify(sel)})`, false);
      if (r.exceptionDetails?.exception?.description?.startsWith('SyntaxError')) throw notATarget(sel, 'cannot read the target');
      if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
      if (r.result.objectId) {
        await outsideFrames(tabId, r.result.objectId);
        return { objectId: r.result.objectId, doc };
      }
    } catch (e) {
      if ((await approved(tabId, s)).loaderId === doc.loaderId) throw e;
    }
    if (Date.now() > end) throw new Error(`no element matches ${sel}`);
    await sleep(50);
  }
}

async function single(tabId, s, sel, filled) {
  if (!s.own || !sel?.startsWith('text=')) return;
  const { doc } = await element(tabId, s, sel);
  const body = `${LIB}return (${MANY})(${JSON.stringify(sel)},matches(${JSON.stringify(sel)}),${filled})`;
  const r = await script(tabId, s, doc, body, true, await lookWorld(tabId, doc));
  await same(tabId, s, doc);
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
  if (r.result.value) throw new Error(r.result.value);
}

async function field(tabId, s, sel) {
  const found = await element(tabId, s, sel);
  if (!s.own || !sel.startsWith('text=')) return found;
  const { result } = await cdp(tabId, 'Runtime.callFunctionOn', { objectId: found.objectId, functionDeclaration: 'function(){return this.closest("label")?.control??this}' });
  return { ...found, objectId: result.objectId };
}

async function on(tabId, objectId, fn, ...values) {
  const r = await cdp(tabId, 'Runtime.callFunctionOn', { objectId, functionDeclaration: fn, arguments: values.map((value) => ({ value })), returnByValue: true, awaitPromise: true });
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
  return r.result.value;
}

const NAP = 'const nap=(ms)=>new Promise((r)=>{const c=new MessageChannel(),end=performance.now()+ms;c.port1.onmessage=()=>performance.now()<end?c.port2.postMessage(0):(c.port1.close(),r());c.port2.postMessage(0)});';
const UNDRAWN = 'not drawn';
const CLICKABLE = `async function(drawn){${NAP}if(document.hidden&&!drawn)return '${UNDRAWN}';const e=this.nodeType===3?this.parentElement:this;const wait=drawn?100:${STALLED};const frame=()=>new Promise(r=>{requestAnimationFrame(()=>r(true));(document.hidden?nap(wait):new Promise(d=>setTimeout(d,wait))).then(()=>r(false))});
if(e.matches(':disabled')||e.closest('[aria-disabled=true]'))return 'disabled';e.scrollIntoView({block:'center',inline:'center',behavior:'instant'});if(!await frame()&&!drawn)return '${UNDRAWN}';const a=e.getBoundingClientRect();await frame();const r=e.getBoundingClientRect();
if(a.x!==r.x||a.y!==r.y||a.width!==r.width||a.height!==r.height)return 'still moving';if(!r.width&&!r.height)return 'not visible';
const controls='a[href],button,input,select,textarea,label,summary,[role=button],[role=link],[role=tab],[role=menuitem]';const own=e.closest(controls);
const labelled=h=>!!e.labels&&[...e.labels].some(l=>l.contains(h));
const same=h=>!!h&&(labelled(h)||((h===e||e.contains(h)||!!own?.contains(h))&&h.closest(controls)===own));
const at=(fx,fy)=>[r.left+r.width*fx,r.top+r.height*fy];
const [x,y]=at(.5,.5),h=document.elementFromPoint(x,y);if(!h)return 'outside the view';if(h===e||e.contains(h)||h.shadowRoot||same(h))return [x,y];
for(const [fx,fy] of [[.25,.25],[.75,.25],[.25,.75],[.75,.75]]){const p=at(fx,fy);if(same(document.elementFromPoint(...p)))return p}
return 'covered by another element'}`;

async function actionable(tabId, s, sel) {
  const end = Date.now() + 5000;
  let drawn = false;
  for (;;) {
    const { objectId, doc } = await element(tabId, s, sel);
    const asked = on(tabId, objectId, CLICKABLE, drawn);
    const at = await (drawn ? drawing(tabId, asked) : asked);
    if (typeof at !== 'string') return { at, doc, drawn };
    if (at === UNDRAWN) {
      drawn = true;
      await draw(tabId);
      continue;
    }
    if (Date.now() > end) throw new Error(`${sel} is ${at}`);
    await sleep(50);
  }
}

async function press(tabId, s, { doc, at, drawn }) {
  const width = await clearOfFrames(tabId, doc, at);
  const mouse = async (type) => {
    await within(live(s, tabId));
    return cdp(tabId, 'Input.dispatchMouseEvent', { type, x: at[0], y: at[1], button: type === 'mouseMoved' ? 'none' : 'left', clickCount: 1 });
  };
  await input(tabId, s, doc, async () => {
    await drawing(tabId, mouse('mouseMoved'), drawn ? 40 : STALLED);
    if ((await within(clearOfFrames(tabId, doc, at))) !== width) throw changed('its layout width is another one');
    const landed = await arrival(tabId, doc, 'pointerdown');
    s.stage = 1;
    s.sent = 'press';
    await mouse('mousePressed');
    const got = await landed().catch(async (e) => {
      s.sent = null;
      await mouse('mouseReleased').catch(() => {});
      throw e;
    });
    if (!got) s.sent = null;
    await mouse('mouseReleased');
    s.sent = null;
    s.stage = got ? 2 : 0;
    if (!got) throw unheard('press');
  });
}

const KEYS = { Enter: 13, Tab: 9, Escape: 27, Backspace: 8, Delete: 46, ArrowLeft: 37, ArrowUp: 38, ArrowRight: 39, ArrowDown: 40, Home: 36, End: 35, PageUp: 33, PageDown: 34, Space: 32 };

function render(nodes) {
  const byId = new Map(nodes.map((n) => [n.nodeId, n]));
  const children = (n) => (n.childIds ?? []).map((id) => byId.get(id)).filter(Boolean);
  const text = (field) => line(field?.value ?? '');
  const shown = (n) => !n.ignored && !['none', 'generic', 'InlineTextBox', 'LineBreak', 'ListMarker', ''].includes(n.role?.value ?? '') && n.name?.value !== 'bwork is driving';
  const holds = (n, name) => children(n).some((c) => (shown(c) && c.role.value !== 'StaticText' && text(c.name) === name) || holds(c, name));
  const out = [];
  const namedByContent = ['button', 'link', 'heading', 'tab', 'menuitem', 'option', 'cell', 'columnheader', 'rowheader'];
  const walk = (n, depth, said) => {
    const name = text(n.name);
    const value = text(n.value);
    const show = shown(n) && !(n.role.value === 'StaticText' && (!name || said.some((t) => t.text === name || (t.whole && t.text.includes(name)))));
    if (show) out.push(`${'  '.repeat(depth)}- ${n.role.value}${name && !holds(n, name) ? ' ' + JSON.stringify(name) : ''}${value ? ' value=' + JSON.stringify(value) : ''}${n.backendDOMNodeId ? ` [ref=${n.backendDOMNodeId}]` : ''}`);
    for (const c of children(n)) walk(c, show ? depth + 1 : depth, show ? [{ text: name, whole: namedByContent.includes(n.role.value) }, { text: value }] : said);
  };
  for (const n of nodes) if (!byId.has(n.parentId)) walk(n, 0, []);
  return out.join('\n');
}

const STEPS = ['click', 'type', 'select', 'press', 'scroll', 'wait', 'goto'];

const TOOLS = {
  async tabs_list(_, s) {
    const a = await agent();
    const rows = (await chrome.tabs.query({})).filter((t) => a.tabs.includes(t.id) || (s.useMyTabs && allowed(t.url, s.sites)));
    const listed = s.sites.filter((entry) => !flaw(entry)).map(line);
    const head = `bwork settings: build ${BUILD}; the person's own tabs: ${s.useMyTabs ? 'open to you on listed sites' : 'closed to you'}; sites: ${listed.join(', ') || 'none'}`;
    if (!rows.length) return `${head}\nno tabs; open one with tab_open`;
    return [head, ...rows.map((t) => `${t.id}\t${a.tabs.includes(t.id) ? 'agent' : 'yours'}\t${allowed(t.url, s.sites) ? `<${t.url}>\ttitle ${quoted(t.title)}` : '(blocked site)'}`)].join('\n');
  },
  async tab_open({ url }, s) {
    if (!allowed(url, s.sites)) throw blocked(url);
    s.url = url;
    const tab = await locked(async () => {
      const a = await agent();
      let tab;
      const win = a.window && (await chrome.windows.get(a.window).catch(() => null));
      await live(s);
      if (win) {
        tab = await chrome.tabs.create({ windowId: a.window, url: 'about:blank', active: !win.focused });
      } else {
        const made = await chrome.windows.create({ url: 'about:blank', focused: false });
        a.window = made.id;
        tab = made.tabs[0];
        a.tabs = [];
      }
      s.tabId = tab.id;
      a.tabs.push(tab.id);
      await chrome.storage.session.set(a);
      const group = a.group && (await chrome.tabGroups.get(a.group).catch(() => null));
      const groupId = await chrome.tabs.group(group ? { tabIds: tab.id, groupId: group.id } : { tabIds: tab.id, createProperties: { windowId: a.window } });
      await chrome.tabGroups.update(groupId, { title: 'bwork', color: 'red' });
      await chrome.storage.session.set({ group: groupId, home: { ...a.home, [tab.id]: { window: a.window, group: groupId } } });
      return tab;
    });
    await note('used', tab.id, Date.now());
    await guard(tab.id).catch(async (e) => {
      await chrome.tabs.remove(tab.id).catch(() => {});
      s.tabId = null;
      throw e;
    });
    s.opened = true;
    await live(s);
    await cdp(tab.id, 'Page.navigate', { url }, silent(), NAVIGATION);
    halted(tab.id, s);
    const closing = await spare(tab.id, s);
    return `${await arrived(tab.id, s)}${closing}`;
  },
  async tab_goto(args, s) {
    if (!allowed(args.url, s.sites)) throw blocked(args.url);
    const tab = await target(args, s);
    s.url = args.url;
    await attach(tab.id, s);
    await live(s, tab.id);
    s.stage = 1;
    const { errorText } = await cdp(tab.id, 'Page.navigate', { url: args.url }, silent(), NAVIGATION);
    s.stage = errorText ? 0 : 2;
    halted(tab.id, s);
    if (errorText) throw new Error(`navigation failed: ${errorText}`);
    return arrived(tab.id, s);
  },
  async tab_close(args, s) {
    const tabId = Number(args.tab);
    if (!(await agent()).tabs.includes(tabId)) throw new Error('only the agent\'s own tabs can be closed');
    if (dialogs.has(tabId)) throw dialogs.get(tabId);
    await watch(tabId).catch(() => {});
    await live(s);
    s.tabId = tabId;
    await limited(tabId, chrome.tabs.remove(tabId));
    s.tabId = null;
    return 'closed';
  },
  async tab_upload(args, s) {
    if (!(await agent()).tabs.includes(Number(args.tab))) throw new Error('only the agent\'s own tabs can be given a file');
    const tab = await target(args, s);
    if (uploading.has(tab.id)) throw new Error('an upload is already running in this tab');
    uploading.add(tab.id);
    try {
      await attach(tab.id, s);
      const doc = await approved(tab.id, s);
      const done = await giveFile(tab.id, s, args);
      await typed(tab.id, doc);
      halted(tab.id, s);
      return done;
    } finally {
      uploading.delete(tab.id);
    }
  },
  async tab_read(args, s) {
    const tab = await target(args, s);
    await attach(tab.id, s);
    const [title, url, text] = await run(tab.id, s, 'return [document.title,location.href,(document.body?.innerText??"").slice(0,100000)]');
    return `<${url}> title ${quoted(title)}\n${block(text)}`;
  },
  async tab_look(args, s) {
    const tab = await target(args, s);
    await attach(tab.id, s);
    const doc = await approved(tab.id, s);
    const r = await script(tab.id, s, doc, `return ${SETTLE}.then(()=>[location.href,document.title,${LOOK}])`, true, await lookWorld(tab.id, doc)).catch(async (e) => { await same(tab.id, s, doc); throw e; });
    await same(tab.id, s, doc);
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
    const [url, title, page] = r.result.value;
    return `url: ${url}\ntitle: ${quoted(title)}\n${block(page.split('\n').slice(2).join('\n'))}`;
  },
  async tab_snapshot(args, s) {
    const tab = await target(args, s);
    await attach(tab.id, s);
    return render((await looking(tab.id, s, () => cdp(tab.id, 'Accessibility.getFullAXTree'))).nodes);
  },
  async tab_steps(args, s) {
    let steps = args.steps;
    try { if (typeof steps === 'string') steps = JSON.parse(steps); } catch { steps = null; }
    if (!Array.isArray(steps) || !steps.length || steps.length > 20) throw new Error('steps is a list of 1 to 20 objects; nothing was done');
    steps.forEach((step, i) => { if (!STEPS.includes(step?.do)) throw new Error(`step ${i + 1}: do is one of ${STEPS.join(', ')}; nothing was done`); });
    const tab = await target(args, s);
    for (const [i, step] of steps.entries()) {
      s.stage = 0;
      s.step = () => {
        const at = `step ${i + 1} of ${steps.length} (${step.do})`;
        if (!s.stage) return `${at} failed, ${i} done before it: `;
        if (s.stage === 1) return `${at} was sent and may have taken effect, ${i} done before it: `;
        if (i + 1 === steps.length) return `all ${steps.length} steps were done; only what came after the last one failed: `;
        return `${at} was done, then failed, so do not repeat it: `;
      };
      await live(s, tab.id);
      await TOOLS[`tab_${step.do}`]({ ...step, tab: tab.id }, s);
    }
    s.step = () => `all ${steps.length} steps were done; only reading the page afterwards failed: `;
    await attach(tab.id, s);
    const [title, url] = await run(tab.id, s, 'return [document.title,location.href]');
    return `${steps.length} steps done. tab ${tab.id}: <${url}> title ${quoted(title)}`;
  },
  async tab_click(args, s) {
    const tab = await target(args, s);
    await attach(tab.id, s);
    await single(tab.id, s, args.target, false);
    await press(tab.id, s, await actionable(tab.id, s, args.target));
    await stayed(tab.id, s);
    return 'clicked';
  },
  async tab_type(args, s) {
    const tab = await target(args, s);
    await attach(tab.id, s);
    await single(tab.id, s, args.target, true);
    const { objectId, doc } = await field(tab.id, s, args.target);
    await live(s, tab.id);
    const why = await on(tab.id, objectId, `function(){if(${JSON.stringify(FRAMES)}.includes(this.tagName))return 'frame';if(this.disabled||this.readOnly)return 'is disabled or read-only';this.scrollIntoView({block:"center"});this.focus();if(this.select)this.select();else if(this.isContentEditable)getSelection().selectAllChildren(this);return ''}`);
    if (why === 'frame') throw inFrame();
    if (why) throw new Error(`${args.target} ${why}`);
    await typed(tab.id, doc);
    const focused = async () => {
      await focusOutsideFrames(tab.id, s);
      if (!(await on(tab.id, objectId, 'function(){const a=this.getRootNode().activeElement;return a===this||(this.isContentEditable&&!!a?.contains(this))}'))) throw new Error(`${args.target} does not take text`);
    };
    await focused();
    await input(tab.id, s, doc, async () => {
      await within(focused());
      await within(live(s, tab.id));
      s.stage = 1;
      await cdp(tab.id, 'Input.insertText', { text: args.text ?? '' });
      s.stage = 2;
    });
    await focusOutsideFrames(tab.id, s).catch((e) => {
      if (e.message === inFrame().message) throw new Error('focus moved into a frame as the text was sent; read the page to see what the field holds');
    });
    return 'typed';
  },
  async tab_select(args, s) {
    const tab = await target(args, s);
    await attach(tab.id, s);
    await single(tab.id, s, args.target, true);
    const { objectId, doc } = await field(tab.id, s, args.target);
    await live(s, tab.id);
    s.stage = 1;
    const ok = await on(tab.id, objectId, 'function(v){const o=[...(this.options??[])].find(o=>o.value===v||o.label===v);if(!o)return false;this.value=o.value;this.dispatchEvent(new Event("input",{bubbles:true}));this.dispatchEvent(new Event("change",{bubbles:true}));return true}', args.value ?? '');
    s.stage = ok ? 2 : 0;
    if (!ok) throw new Error(`${args.target} has no option ${args.value}`);
    await typed(tab.id, doc);
    return 'selected';
  },
  async tab_press(args, s) {
    const tab = await target(args, s);
    await attach(tab.id, s);
    const key = args.key ?? '';
    const code = KEYS[key] ?? (key.length === 1 ? key.toUpperCase().charCodeAt(0) : 0);
    if (!code) throw new Error(`unknown key ${key}`);
    const base = { key: key === 'Space' ? ' ' : key, windowsVirtualKeyCode: code, nativeVirtualKeyCode: code };
    const text = key === 'Enter' ? '\r' : key === 'Space' ? ' ' : key.length === 1 ? key : '';
    if (WRITES.test(key)) await typed(tab.id, await approved(tab.id, s));
    await focusOutsideFrames(tab.id, s);
    await input(tab.id, s, null, async () => {
      await within(focusOutsideFrames(tab.id, s));
      await within(live(s, tab.id));
      const landed = await arrival(tab.id, await approved(tab.id, s), 'keydown');
      s.stage = 1;
      s.sent = 'key';
      await cdp(tab.id, 'Input.dispatchKeyEvent', text ? { type: 'keyDown', ...base, text } : { type: 'rawKeyDown', ...base });
      const release = async () => {
        await within(live(s, tab.id));
        await cdp(tab.id, 'Input.dispatchKeyEvent', { type: 'keyUp', ...base });
      };
      const got = await landed().catch(async (e) => {
        s.sent = null;
        await release().catch(() => {});
        throw e;
      });
      await release();
      s.sent = null;
      s.stage = got ? 2 : 0;
      if (!got) throw unheard('key');
    });
    await stayed(tab.id, s);
    return 'pressed';
  },
  async tab_scroll(args, s) {
    const tab = await target(args, s);
    await attach(tab.id, s);
    await live(s, tab.id);
    return `scrolled to y=${await run(tab.id, s, `scrollBy(0,${Number(args.dy) || 600});return Math.round(scrollY)`)}`;
  },
  async tab_wait(args, s) {
    const tab = await target(args, s);
    await attach(tab.id, s);
    await element(tab.id, s, args.target);
    return 'found';
  },
  async tab_screenshot(args, s) {
    const tab = await target(args, s);
    await attach(tab.id, s);
    const unseen = new Error('no frame within 10 s; is the window hidden or the screen locked?');
    const shot = await looking(tab.id, s, () => cdp(tab.id, 'Page.captureScreenshot', { format: 'png' }, unseen));
    return { image: shot.data };
  },
};
