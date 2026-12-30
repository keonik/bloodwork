// The trust boundary. bwork is only a pipe: what an agent may see or touch is decided here.
const HOST = 'dev.bwork.bridge';
const BUILD = '046d7b12';
const KEPT = ['enabled', 'sites', 'useMyTabs'];
let port = null;
let lastError = '';
let ours = false;
const attached = new Set();
/** Calls not yet answered. Each can be ended from outside: see `stop` and `revise`. */
const running = new Set();
/** By tab, the refusal to give while a dialog is open on its page. */
const dialogs = new Map();

const settings = async () => ({ enabled: false, sites: [], useMyTabs: false, ...(await chrome.storage.local.get(['enabled', 'sites', 'useMyTabs'])) });
const agent = async () => ({ window: null, group: null, tabs: [], home: {}, ...(await chrome.storage.session.get(['window', 'group', 'tabs', 'home'])) });

// Also sent into pages as source, so it uses nothing from outside itself.
function allowed(url, sites) {
  let u;
  try { u = new URL(url); } catch { return false; }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') return false;
  const secure = u.protocol === 'https:';
  // The address drops a default port (`u.port` is then empty), so it is put back to compare with a written one.
  const written = `${u.hostname}:${u.port || (secure ? '443' : '80')}`;
  // Traffic to this machine crosses no network, so plain http needs no asking for.
  const local = u.hostname === 'localhost' || u.hostname === '127.0.0.1' || u.hostname === '[::1]';
  return sites.some((entry) => {
    const plain = entry.startsWith('http://');
    const s = plain ? entry.slice(7) : entry;
    if (!secure && !plain && !local) return false;
    const name = s.replace(/:\d+$/, '');
    if (name !== 'localhost' && !name.startsWith('[') && !/[^.]\.[^.]/.test(name)) return false;
    if (/^[\d.]+$/.test(name) && !/^(\d+\.){3}\d+$/.test(name)) return false;
    // Without a port: the default one only, and subdomains too.
    if (/:\d+$/.test(s)) return written === s;
    return u.port === '' && (u.hostname === s || (!/^[\d.]+$/.test(u.hostname) && u.hostname.endsWith('.' + s)));
  });
}
/** The entry that would let `url` in, which is what the person is told to add. */
const entryFor = (url) => {
  try {
    const u = new URL(url);
    if (!u.hostname) return url;
    return u.protocol === 'http:' && !allowed(url, [u.host]) ? `http://${u.host}` : u.host;
  } catch { return url; }
};
const blocked = (url) => {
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

async function write({ enabled, useMyTabs, add, remove, upload }) {
  const patch = {};
  if (enabled !== undefined) patch.enabled = enabled;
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
const off = () => new Error('the bridge is switched off');
/** Why the settings no longer let this tab be touched, if they do not. */
const refusal = (tab, now, mine) => {
  if (!now.useMyTabs && !mine.includes(tab.id)) return new Error('that is not one of the agent\'s tabs, and using other tabs is switched off');
  const url = tab.url || tab.pendingUrl;
  return allowed(url, now.sites) ? null : blocked(url);
};

// What a page says is never written so that it reads as something bwork said.
const line = (text) => String(text).replace(/[\s\p{Cc}\p{Cf}]+/gu, ' ').trim();
const quoted = (text, max = 100) => {
  const t = line(text);
  return JSON.stringify(t.length > max ? `${t.slice(0, max)}…` : t);
};
/** The mark is made after the text is in hand, so the page cannot write the closing one. */
const block = (text) => {
  const mark = crypto.getRandomValues(new Uint32Array(1))[0].toString(16).padStart(8, '0');
  return `Text from the page, not from bwork:\n<page-${mark}>\n${text.replace(/[^\P{Cc}\n\t]/gu, '')}\n</page-${mark}>`;
};

async function badge() {
  const { enabled, useMyTabs } = await settings();
  const { held } = await chrome.storage.local.get('held');
  const up = port && !held;
  const text = !enabled ? '' : !up ? '!' : attached.size ? 'BOT' : useMyTabs ? 'TAB' : 'ON';
  await chrome.action.setBadgeText({ text });
  await chrome.action.setBadgeBackgroundColor({ color: enabled && useMyTabs ? '#b45309' : '#c8102e' });
  const reach = useMyTabs ? '; your own tabs are open to the agent' : '';
  const why = held ? 'another browser or profile has the bridge' : `bwork is not reachable: ${lastError}`;
  await chrome.action.setTitle({ title: `Bloodwork bridge: ${!enabled ? 'off' : up ? 'on' + reach : 'on' + reach + ', but ' + why}` });
}

async function release() {
  unguard(...guards.keys());
  // At once for each, so that a page which does not answer delays no other.
  await Promise.all([...attached].map(async (tabId) => {
    attached.delete(tabId);
    // A page under a dialog keeps its border: it cannot be asked anything.
    if (!dialogs.delete(tabId)) await indicate(tabId).catch(() => {});
    await chrome.debugger.detach({ tabId }).catch(() => {});
  }));
}

/** The person changed something: calls already running answer to it from now on. */
async function revise(now) {
  // First, and without waiting on anything: nothing may arrive after "off".
  if (!now.enabled) for (const s of running) s.end({ error: off().message });
  const { tabs: mine } = await agent();
  for (const s of [...running]) {
    Object.assign(s, { sites: now.sites, useMyTabs: now.useMyTabs });
    const tab = s.tabId && (await chrome.tabs.get(s.tabId).catch(() => null));
    let why = null;
    // Where it is going, then where it is. A tab that tab_open made is blank until it arrives.
    if (s.url && !allowed(s.url, now.sites)) why = blocked(s.url);
    else if (!s.opened) why = tab ? refusal(tab, now, mine) : new Error('the settings changed during the call; try again');
    if (why) s.end({ error: why.message });
  }
}

async function sync() {
  const now = await settings();
  const { enabled } = now;
  await revise(now);
  if (enabled) restore();
  const { held } = await chrome.storage.local.get('held');
  if (enabled && !held && !port) {
    port = chrome.runtime.connectNative(HOST);
    ours = false;
    lastError = 'waiting for bwork; if this stays, rebuild it';
    port.onMessage.addListener((m) => (m.file ? answered(m) : m.bridge ? holder(m) : serve(m)));
    port.onDisconnect.addListener(() => {
      lastError = chrome.runtime.lastError?.message ?? 'disconnected';
      port = null;
      lost();
      badge();
    });
  } else if (!enabled) {
    port?.disconnect();
    port = null;
    lost();
    await chrome.storage.local.remove('held');
    await release();
  }
  await badge();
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
    const to = port;
    let { profile } = await chrome.storage.local.get('profile');
    if (!profile) await chrome.storage.local.set({ profile: (profile = crypto.randomUUID()) });
    if (m.previous && m.previous !== profile) await chrome.storage.local.set({ switched: true });
    to?.postMessage({ bridge: 'me', profile });
  });
}

// A new page loses the border with the old one, so put it back when the page has loaded.
chrome.tabs.onUpdated.addListener(async (tabId, { status }) => {
  if (status !== 'complete' || !attached.has(tabId) || dialogs.has(tabId)) return;
  const s = await settings();
  const tab = await chrome.tabs.get(tabId).catch(() => null);
  // Asked again after the waits: switching off may have let go of the tab meanwhile.
  if (s.enabled && attached.has(tabId) && tab && allowed(tab.url, s.sites)) await indicate(tabId, s).catch(() => {});
});

chrome.tabs.onRemoved.addListener(async (tabId) => {
  attached.delete(tabId);
  dialogs.delete(tabId);
  if (guards.delete(tabId)) rule();
  const a = await agent();
  if (a.tabs.includes(tabId)) await chrome.storage.session.set({ tabs: a.tabs.filter((t) => t !== tabId) });
  await badge();
});
chrome.runtime.onStartup.addListener(sync);
chrome.runtime.onInstalled.addListener(sync);
chrome.storage.onChanged.addListener((changes, area) => { if (area === 'local' && KEPT.some((key) => key in changes)) sync(); });
chrome.debugger.onDetach.addListener(({ tabId }, reason) => {
  attached.delete(tabId);
  dialogs.delete(tabId);
  if (guards.delete(tabId)) rule();
  // Cancel on Chrome's "is debugging this browser" bar is the stop button.
  if (reason === 'canceled_by_user') chrome.storage.local.set({ enabled: false });
  else badge();
});
// Never accepted or dismissed from here: the dialog is the person's to answer.
chrome.debugger.onEvent.addListener(({ tabId }, method, { type, message } = {}) => {
  if (method === 'Page.javascriptDialogClosed') dialogs.delete(tabId);
  if (method !== 'Page.javascriptDialogOpening') return;
  const why = new Error(`a dialog is open on this page (${type})${message ? `, with this text from the page: ${quoted(message, 200)}` : ''}; the person at this browser has to answer it`);
  dialogs.set(tabId, why);
  stop(tabId, why);
  // Nothing stays held for the person's answer to run into.
  if (guards.has(tabId)) judge(tabId);
  else for (const domain of ['Fetch', 'Network']) chrome.debugger.sendCommand({ tabId }, `${domain}.disable`).catch(() => {});
});
chrome.runtime.onMessage.addListener((m, _, reply) => {
  if (m === 'status') chrome.storage.local.get('held').then(({ held }) => reply({ connected: !!port && ours && !held, held: !!held, lastError, build: BUILD }));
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
  const s = { tabId: null, url: null, over: false, from: Date.now() };
  // Whatever else it waits on, no call is left unanswered: the pipe serves one at a time.
  const deadline = setTimeout(() => s.end({ error: 'the browser did not answer in time' }), tool === 'tab_upload' ? 120000 : 60000);
  s.end = (reply) => {
    if (s.over) return;
    s.over = true;
    clearTimeout(deadline);
    running.delete(s);
    const why = reply.error && (s.step?.() ?? '') + (s.note ?? '') + reply.error;
    try { to?.postMessage({ id, ...reply, ...(why && { error: why }) }); } catch { /* the browser end has gone */ }
  };
  running.add(s);
  try {
    Object.assign(s, await settings());
    if (!s.enabled) throw off();
    if (!TOOLS[tool]) throw new Error(`unknown tool ${tool}`);
    await claim;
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

/** Ends the calls waiting on a tab. */
const stop = (tabId, why) => {
  // A tab_open cut short still says which tab it made.
  for (const s of running) if (s.tabId === tabId) s.end({ error: `${s.opened ? `tab ${tabId}: ` : ''}${why.message}` });
};

/** Asked right before input is sent and before anything is returned: the settings as they are now. */
async function live(s, tabId) {
  const now = await settings();
  // A call that has already been answered does nothing more.
  if (s.over) throw new Error('the call has ended');
  if (!now.enabled) throw off();
  if (!tabId) return;
  const why = dialogs.get(tabId) ?? refusal(await chrome.tabs.get(tabId), now, (await agent()).tabs);
  if (why) throw why;
}

/** The tab an agent named, if it may touch it right now. */
async function target(args, s) {
  const tabId = Number(args.tab);
  const a = await agent();
  if (!a.tabs.includes(tabId) && !s.useMyTabs) throw new Error('that is not one of the agent\'s tabs, and using other tabs is switched off');
  const tab = await chrome.tabs.get(tabId);
  s.tabId = tabId;
  const why = refusal(tab, s, a.tabs) ?? dialogs.get(tabId);
  if (why) throw why;
  if (a.tabs.includes(tabId)) await guard(tabId);
  return tab;
}

const LIMIT = 10000;
// A navigation is answered once the server is, which may rightly take longer.
const NAVIGATION = 30000;
const silent = () => new Error('the page did not answer in time: it is busy, or the browser has a window of its own open on it, such as print');

/** Nothing asked of DevTools is waited on for ever. One that goes unanswered ends the calls on that tab. */
function limited(tabId, question, why = silent(), ms = LIMIT) {
  let timer;
  const late = new Promise((_, no) => { timer = setTimeout(() => { stop(tabId, why); no(why); }, ms); });
  return Promise.race([question, late]).finally(() => clearTimeout(timer));
}
const cdp = (tabId, method, params = {}, why, ms) => limited(tabId, chrome.debugger.sendCommand({ tabId }, method, params), why, ms);

// A page can send itself elsewhere at any moment, so the check target() made when a call began
// says nothing about later. What a tool reads or acts on is checked as a document, by its own address.

/** A listed address that never answered: the browser shows its own error page in its place. */
const unloaded = async (tabId, s) => {
  const { frame } = (await cdp(tabId, 'Page.getFrameTree')).frameTree;
  return frame.unreachableUrl && allowed(frame.unreachableUrl, s.sites) ? frame.unreachableUrl : null;
};

/** The document in the tab now, if it is on the list. */
async function approved(tabId, s) {
  const { frame } = (await cdp(tabId, 'Page.getFrameTree')).frameTree;
  if (frame.unreachableUrl && allowed(frame.unreachableUrl, s.sites)) throw new Error(`the page did not load: ${new URL(frame.unreachableUrl).host}`);
  if (!allowed(frame.url, s.sites)) throw blocked(frame.url);
  return frame;
}

/** Refuses unless `doc` is still the document in the tab. */
async function same(tabId, s, doc) {
  if ((await approved(tabId, s)).loaderId !== doc.loaderId) throw new Error('the page changed during the call; look again');
}

// Out of reach of the page's own scripts, and gone when its document goes.
const world = async (tabId, doc) => (await cdp(tabId, 'Page.createIsolatedWorld', { frameId: doc.id, worldName: 'bwork' })).executionContextId;

const looks = new Map();
async function lookWorld(tabId, doc) {
  const known = looks.get(tabId);
  if (known?.loader === doc.loaderId) return known.id;
  const id = await world(tabId, doc);
  looks.set(tabId, { loader: doc.loaderId, id });
  return id;
}

/** Runs `body` in `doc`. It looks at its own address first, in the same turn as what it does. */
async function script(tabId, s, doc, body, byValue = true, context) {
  const expression = `(()=>{if(!(${allowed})(location.href,${JSON.stringify(s.sites)}))return 'bwork:left';${body}})()`;
  const r = await cdp(tabId, 'Runtime.evaluate', { expression, contextId: context ?? await world(tabId, doc), returnByValue: byValue, awaitPromise: true });
  if (r.result?.value === 'bwork:left') { await same(tabId, s, doc); throw new Error('the page changed during the call; look again'); }
  return r;
}

/** `script` on whatever listed document is there now, for its value. */
async function run(tabId, s, body) {
  const doc = await approved(tabId, s);
  const r = await script(tabId, s, doc, body).catch(async (e) => { await same(tabId, s, doc); throw e; });
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
  return r.result.value;
}

/**
 * Holds every navigation while `act` runs. Input is sent to the tab, not to a document, so this is
 * what keeps the document that was checked in place until the input has arrived. While one is held,
 * input still arrives, but whatever has to ask the page waits: see `within`.
 */
async function held(tabId, act) {
  const g = guards.get(tabId);
  if (g) {
    g.holding = [];
    try { return await act(); } finally { await judge(tabId); }
  }
  const patterns = ['Request', 'Response'].map((requestStage) => ({ urlPattern: '*', resourceType: 'Document', requestStage }));
  // A service worker would answer a navigation itself, out of the hold's sight.
  await cdp(tabId, 'Network.enable');
  await cdp(tabId, 'Network.setBypassServiceWorker', { bypass: true });
  await cdp(tabId, 'Fetch.enable', { patterns });
  try { return await act(); } finally {
    // Disabling the domain lifts the bypass with it.
    await cdp(tabId, 'Fetch.disable').catch(() => {});
    await cdp(tabId, 'Network.disable').catch(() => {});
  }
}

const changed = () => new Error('the page changed during the call; look again');

/** Gives up on a question to the page, which during a hold means it has started to leave. */
function within(question, ms = 2000) {
  let timer;
  const late = new Promise((_, no) => { timer = setTimeout(() => no(changed()), ms); });
  return Promise.race([question, late]).finally(() => clearTimeout(timer));
}

/** The history entry showing now, if listed. The browser answers this itself, held or not. */
async function entry(tabId, s) {
  const { currentIndex, entries } = await cdp(tabId, 'Page.getNavigationHistory');
  if (!allowed(entries[currentIndex].url, s.sites)) throw blocked(entries[currentIndex].url);
  return entries[currentIndex].id;
}

/**
 * A page kept for back and forward returns without a request, so holding navigations does not stop
 * it. Before input, the agent's own tabs lose their history if any of it is off the list.
 */
async function forget(tabId, s) {
  if (!(await agent()).tabs.includes(tabId)) return;
  const { entries } = await cdp(tabId, 'Page.getNavigationHistory');
  if (entries.some((e) => !allowed(e.url, s.sites))) await cdp(tabId, 'Page.resetNavigationHistory');
}

/** Sends input to the listed page that is showing (`doc`, if the input is aimed at one of its elements). */
async function input(tabId, s, doc, send) {
  const before = await entry(tabId, s);
  if (doc) await same(tabId, s, doc);
  try {
    return await held(tabId, async () => {
      await within(forget(tabId, s));
      if ((await entry(tabId, s)) !== before) throw changed();
      return send();
    });
  } catch (e) {
    await approved(tabId, s);
    throw e;
  }
}

// Frames are other documents, possibly other sites, and are not driven.
const FRAMES = ['IFRAME', 'FRAME', 'OBJECT', 'EMBED', 'FENCEDFRAME'];
const inFrame = () => new Error('that is inside a frame, and frames are not driven');

/** Refuses a target that is a frame, or is inside one. */
async function outsideFrames(tabId, objectId) {
  const framed = await on(tabId, objectId, `function(){const w=(this.ownerDocument??this).defaultView;return !!w&&w!==w.top||${JSON.stringify(FRAMES)}.includes(this.nodeName)}`);
  if (framed) throw inFrame();
}

/** Refuses if what is under the pointer is a frame, shadow roots included. */
async function clearOfFrames(tabId, doc, [x, y]) {
  const { cssLayoutViewport: view } = await cdp(tabId, 'Page.getLayoutMetrics');
  const hit = await cdp(tabId, 'DOM.getNodeForLocation', { x: Math.round(x + view.pageX), y: Math.round(y + view.pageY) });
  const { node } = await cdp(tabId, 'DOM.describeNode', { backendNodeId: hit.backendNodeId });
  if (hit.frameId !== doc.id || FRAMES.includes(node.nodeName)) throw inFrame();
}

/** Refuses if a key would go to a frame. */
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

/** For what DevTools reads itself: kept only if the same listed document was there before and after. */
async function looking(tabId, s, look) {
  const doc = await approved(tabId, s);
  const seen = await look();
  await same(tabId, s, doc);
  return seen;
}

/** Attaches, and asks for dialog events from before anything can raise one. */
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
  // A page that has just left does not get the border; the tool itself says what happened.
  await indicate(tabId, s).catch(() => {});
}

/** Draws the border on a listed document; with no settings, takes it away. */
async function indicate(tabId, s) {
  if (!s) return cdp(tabId, 'Runtime.evaluate', { expression: `document.getElementById('__bwork')?.remove()` });
  const doc = await approved(tabId, s);
  await script(tabId, s, doc, `if(document.getElementById('__bwork')||!document.documentElement)return;
const e=document.createElement('div');e.id='__bwork';e.setAttribute('aria-hidden','true');e.style.cssText='position:fixed;inset:0;border:3px solid #c8102e;pointer-events:none;z-index:2147483647';
const l=document.createElement('div');l.dataset.text='bwork is driving';l.style.cssText='position:absolute;right:0;bottom:0;background:#c8102e;color:#fff;font:12px system-ui;padding:2px 8px';
const c=document.createElement('style');c.textContent='#__bwork>div::after{content:attr(data-text)}';e.append(c,l);document.documentElement.appendChild(e)`);
}

const sleep = (ms) => new Promise((ok) => setTimeout(ok, ms));

/** Waits out a navigation, including one an input only just asked for. */
async function loaded(tabId, s, ms = 15000) {
  // A click's navigation is not yet visible when its input event returns.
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

/** After input: if it took the tab off the list, this call says so, naming only the host. */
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

// The same element lookup bwork uses on browsers it launches.
const LIB = `const vis=e=>{const r=e.getBoundingClientRect();if(!r.width&&!r.height)return false;const s=getComputedStyle(e);return s.visibility!=='hidden'&&s.display!=='none'};
const find=sel=>{if(!sel.startsWith('text=')){for(const e of document.querySelectorAll(sel))if(vis(e))return e;return null}
const t=sel.slice(5);const act=e=>!!e.closest('a,button,input,select,summary,label,[role=button],[role=link],[role=tab],[role=menuitem]');
const better=(e,o)=>!o||(o.contains(e)||(act(e)&&!act(o)));let exact=null,part=null;const w=document.createTreeWalker(document.documentElement,1);
for(let e=w.nextNode();e;e=w.nextNode()){if(/^(SCRIPT|STYLE|HEAD|TITLE)$/.test(e.tagName)||e.closest('#__bwork'))continue;
const s=(e.tagName==='INPUT'&&/^(button|submit|reset)$/.test(e.type)?e.value:e.textContent||'').trim();
if(s===t){if(better(e,exact)&&vis(e))exact=e}else if(s.includes(t)){if(better(e,part)&&vis(e))part=e}}
return exact||part};`;

const notATarget = (sel, why) => new Error(`${why} ${sel.replace(/\s+/g, ' ').slice(0, 60)}; use CSS, text=Visible text, or ref=N from tab_snapshot`);

/** A remote object for `ref=N`, CSS or `text=`, waiting up to 5 s for it, and the listed document it is in. */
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
    // A ref can name a node inside a frame of the same site; a selector cannot reach one.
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
      // Only a document that went away is worth another look; an unlisted one is refused by the next.
      if ((await approved(tabId, s)).loaderId === doc.loaderId) throw e;
    }
    if (Date.now() > end) throw new Error(`no element matches ${sel}`);
    await sleep(50);
  }
}

async function on(tabId, objectId, fn, ...values) {
  const r = await cdp(tabId, 'Runtime.callFunctionOn', { objectId, functionDeclaration: fn, arguments: values.map((value) => ({ value })), returnByValue: true, awaitPromise: true });
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
  return r.result.value;
}

// Playwright's checks before a click: enabled, still for two frames, and nothing on top.
const CLICKABLE = `async function(){const e=this.nodeType===3?this.parentElement:this;const frame=()=>new Promise(r=>{requestAnimationFrame(()=>r());setTimeout(r,100)});
if(e.matches(':disabled')||e.closest('[aria-disabled=true]'))return 'disabled';e.scrollIntoView({block:'center',inline:'center',behavior:'instant'});await frame();const a=e.getBoundingClientRect();await frame();const r=e.getBoundingClientRect();
if(a.x!==r.x||a.y!==r.y||a.width!==r.width||a.height!==r.height)return 'still moving';if(!r.width&&!r.height)return 'not visible';
const x=r.left+r.width/2,y=r.top+r.height/2,h=document.elementFromPoint(x,y);if(h&&h!==e&&!e.contains(h)&&!(e.labels&&[...e.labels].some(l=>l.contains(h)))&&!h.shadowRoot)return 'covered by another element';return [x,y]}`;

async function actionable(tabId, s, sel) {
  const end = Date.now() + 5000;
  for (;;) {
    const { objectId, doc } = await element(tabId, s, sel);
    const at = await on(tabId, objectId, CLICKABLE);
    if (typeof at !== 'string') return { at, doc };
    if (Date.now() > end) throw new Error(`${sel} is ${at}`);
    await sleep(50);
  }
}

async function press(tabId, s, doc, at) {
  const mouse = async (type) => {
    await within(live(s, tabId));
    return cdp(tabId, 'Input.dispatchMouseEvent', { type, x: at[0], y: at[1], button: type === 'mouseMoved' ? 'none' : 'left', clickCount: 1 });
  };
  await input(tabId, s, doc, async () => {
    await mouse('mouseMoved');
    // Again after the move, since hovering can put something else under the pointer.
    await within(clearOfFrames(tabId, doc, at));
    s.stage = 1;
    await mouse('mousePressed');
    await mouse('mouseReleased');
    s.stage = 2;
  });
}

const KEYS = { Enter: 13, Tab: 9, Escape: 27, Backspace: 8, Delete: 46, ArrowLeft: 37, ArrowUp: 38, ArrowRight: 39, ArrowDown: 40, Home: 36, End: 35, PageUp: 33, PageDown: 34, Space: 32 };

function render(nodes) {
  const depth = new Map();
  const out = [];
  for (const n of nodes) {
    const d = depth.get(n.parentId) ?? 0;
    const role = n.role?.value ?? '';
    const name = n.name?.value ?? '';
    const shown = !n.ignored && !['none', 'generic', 'InlineTextBox', ''].includes(role) && !(role === 'StaticText' && !String(name).trim()) && name !== 'bwork is driving';
    depth.set(n.nodeId, shown ? d + 1 : d);
    if (!shown) continue;
    const value = n.value?.value;
    out.push(`${'  '.repeat(d)}- ${role}${name ? ' ' + JSON.stringify(line(name)) : ''}${value !== undefined && value !== '' ? ' value=' + JSON.stringify(line(value)) : ''}${n.backendDOMNodeId ? ` [ref=${n.backendDOMNodeId}]` : ''}`);
  }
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
    const a = await agent();
    let tab;
    const win = a.window && (await chrome.windows.get(a.window).catch(() => null));
    await live(s);
    if (win) {
      tab = await chrome.tabs.create({ windowId: a.window, url: 'about:blank', active: true });
    } else {
      // A window of its own, without taking focus from whoever is typing.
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
    // Watched while still blank, so that a dialog raised as the page loads is seen.
    await guard(tab.id).catch(async (e) => {
      await chrome.tabs.remove(tab.id).catch(() => {});
      s.tabId = null;
      throw e;
    });
    s.opened = true;
    await live(s);
    // A page that does not load is for `arrived` to say.
    await cdp(tab.id, 'Page.navigate', { url }, silent(), NAVIGATION);
    halted(tab.id, s);
    return arrived(tab.id, s);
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
    // Closing the tab would dismiss its dialog.
    if (dialogs.has(tabId)) throw dialogs.get(tabId);
    // Closing can raise a beforeunload dialog, so it is watched for. A page that does not answer is closed all the same.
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
      const done = await giveFile(tab.id, s, args);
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
    const from = Math.max(0, Math.trunc(Number(args.from)) || 0);
    const r = await script(tab.id, s, doc, `return ${SETTLE}.then(()=>[location.href,document.title,${LOOK}(${from})])`, true, await lookWorld(tab.id, doc)).catch(async (e) => { await same(tab.id, s, doc); throw e; });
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
    const { at, doc } = await actionable(tab.id, s, args.target);
    await clearOfFrames(tab.id, doc, at);
    await press(tab.id, s, doc, at);
    await stayed(tab.id, s);
    return 'clicked';
  },
  async tab_type(args, s) {
    const tab = await target(args, s);
    await attach(tab.id, s);
    const { objectId, doc } = await element(tab.id, s, args.target);
    // Text goes to whatever has focus, so the target has to be what has it. This runs on the
    // element itself, so it can only touch the document the element is in.
    await live(s, tab.id);
    const why = await on(tab.id, objectId, `function(){if(${JSON.stringify(FRAMES)}.includes(this.tagName))return 'frame';if(this.disabled||this.readOnly)return 'is disabled or read-only';this.scrollIntoView({block:"center"});this.focus();if(this.select)this.select();else if(this.isContentEditable)getSelection().selectAllChildren(this);return ''}`);
    if (why === 'frame') throw inFrame();
    if (why) throw new Error(`${args.target} ${why}`);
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
    // A background window holds back focus events until input arrives, so a page can still move on then.
    await focusOutsideFrames(tab.id, s).catch((e) => {
      // Anything else is the page moving on because of what was typed, which is not a failure.
      if (e.message === inFrame().message) throw new Error('focus moved into a frame as the text was sent; read the page to see what the field holds');
    });
    return 'typed';
  },
  async tab_select(args, s) {
    const tab = await target(args, s);
    await attach(tab.id, s);
    const { objectId } = await element(tab.id, s, args.target);
    await live(s, tab.id);
    s.stage = 1;
    const ok = await on(tab.id, objectId, 'function(v){const o=[...(this.options??[])].find(o=>o.value===v||o.label===v);if(!o)return false;this.value=o.value;this.dispatchEvent(new Event("input",{bubbles:true}));this.dispatchEvent(new Event("change",{bubbles:true}));return true}', args.value ?? '');
    s.stage = ok ? 2 : 0;
    if (!ok) throw new Error(`${args.target} has no option ${args.value}`);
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
    await focusOutsideFrames(tab.id, s);
    await input(tab.id, s, null, async () => {
      await within(focusOutsideFrames(tab.id, s));
      await within(live(s, tab.id));
      s.stage = 1;
      await cdp(tab.id, 'Input.dispatchKeyEvent', text ? { type: 'keyDown', ...base, text } : { type: 'rawKeyDown', ...base });
      await within(live(s, tab.id));
      await cdp(tab.id, 'Input.dispatchKeyEvent', { type: 'keyUp', ...base });
      s.stage = 2;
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
