const HOST = 'dev.bwork.bridge';
let port = null;
let lastError = '';
const attached = new Set();
const running = new Set();
const dialogs = new Map();

const settings = async () => ({ enabled: false, sites: [], useMyTabs: false, ...(await chrome.storage.local.get(['enabled', 'sites', 'useMyTabs'])) });
const agent = async () => ({ window: null, tabs: [], ...(await chrome.storage.session.get(['window', 'tabs'])) });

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
    return /:\d+$/.test(s) ? written === s : u.port === '' && (u.hostname === s || u.hostname.endsWith('.' + s));
  });
}
const entryFor = (url) => {
  try {
    const u = new URL(url);
    if (!u.hostname) return url;
    return u.protocol === 'http:' && !allowed(url, [u.host]) ? `http://${u.host}` : u.host;
  } catch { return url; }
};
const blocked = (url) => new Error(`${entryFor(url)} is not on the allow list; the person at this browser can add it in the Bloodwork popup`);
const off = () => new Error('the bridge is switched off');
const refusal = (tab, now, mine) => {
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

async function badge() {
  const { enabled } = await settings();
  const text = !enabled ? '' : attached.size ? 'BOT' : port ? 'ON' : '!';
  await chrome.action.setBadgeText({ text });
  await chrome.action.setBadgeBackgroundColor({ color: '#c8102e' });
  await chrome.action.setTitle({ title: `Bloodwork bridge: ${!enabled ? 'off' : port ? 'on' : 'on, but bwork is not reachable: ' + lastError}` });
}

async function release() {
  await Promise.all([...attached].map(async (tabId) => {
    attached.delete(tabId);
    if (!dialogs.delete(tabId)) await indicate(tabId).catch(() => {});
    await chrome.debugger.detach({ tabId }).catch(() => {});
  }));
}

async function revise(now) {
  if (!now.enabled) for (const s of running) s.end({ error: off().message });
  const { tabs: mine } = await agent();
  for (const s of [...running]) {
    Object.assign(s, { sites: now.sites, useMyTabs: now.useMyTabs });
    const tab = s.tabId && (await chrome.tabs.get(s.tabId).catch(() => null));
    let why = null;
    if (s.url && !allowed(s.url, now.sites)) why = blocked(s.url);
    else if (!s.opened) why = tab ? refusal(tab, now, mine) : new Error('the settings changed during the call; try again');
    if (why) s.end({ error: why.message });
  }
}

async function sync() {
  const now = await settings();
  const { enabled } = now;
  await revise(now);
  if (enabled && !port) {
    port = chrome.runtime.connectNative(HOST);
    port.onMessage.addListener(serve);
    port.onDisconnect.addListener(() => { lastError = chrome.runtime.lastError?.message ?? 'disconnected'; port = null; badge(); });
  } else if (!enabled) {
    port?.disconnect();
    port = null;
    await release();
  }
  await badge();
}

chrome.tabs.onUpdated.addListener(async (tabId, { status }) => {
  if (status !== 'complete' || !attached.has(tabId) || dialogs.has(tabId)) return;
  const s = await settings();
  const tab = await chrome.tabs.get(tabId).catch(() => null);
  if (s.enabled && attached.has(tabId) && tab && allowed(tab.url, s.sites)) await indicate(tabId, s).catch(() => {});
});

chrome.tabs.onRemoved.addListener(async (tabId) => {
  attached.delete(tabId);
  dialogs.delete(tabId);
  const a = await agent();
  if (a.tabs.includes(tabId)) await chrome.storage.session.set({ tabs: a.tabs.filter((t) => t !== tabId) });
  await badge();
});
chrome.runtime.onStartup.addListener(sync);
chrome.runtime.onInstalled.addListener(sync);
chrome.storage.onChanged.addListener((_, area) => { if (area === 'local') sync(); });
chrome.debugger.onDetach.addListener(({ tabId }, reason) => {
  attached.delete(tabId);
  dialogs.delete(tabId);
  if (reason === 'canceled_by_user') chrome.storage.local.set({ enabled: false });
  else badge();
});
chrome.debugger.onEvent.addListener(({ tabId }, method, { type, message } = {}) => {
  if (method === 'Page.javascriptDialogClosed') dialogs.delete(tabId);
  if (method !== 'Page.javascriptDialogOpening') return;
  const why = new Error(`a dialog is open on this page (${type})${message ? `, with this text from the page: ${quoted(message, 200)}` : ''}; the person at this browser has to answer it`);
  dialogs.set(tabId, why);
  stop(tabId, why);
  for (const domain of ['Fetch', 'Network']) chrome.debugger.sendCommand({ tabId }, `${domain}.disable`).catch(() => {});
});
chrome.runtime.onMessage.addListener((m, _, reply) => {
  if (m === 'status') reply({ connected: !!port, lastError });
});
sync();

async function serve({ id, tool, args }) {
  const to = port;
  const s = { tabId: null, url: null, over: false };
  const deadline = setTimeout(() => s.end({ error: 'the browser did not answer in time' }), 60000);
  s.end = (reply) => {
    if (s.over) return;
    s.over = true;
    clearTimeout(deadline);
    running.delete(s);
    try { to?.postMessage({ id, ...reply }); } catch {}
  };
  running.add(s);
  try {
    Object.assign(s, await settings());
    if (!s.enabled) throw off();
    if (!TOOLS[tool]) throw new Error(`unknown tool ${tool}`);
    const out = await TOOLS[tool](args ?? {}, s);
    await live(s, s.tabId);
    s.end(typeof out === 'string' ? { result: out } : out);
  } catch (e) {
    s.end({ error: String(e?.message ?? e) });
  }
}

const stop = (tabId, why) => {
  for (const s of running) if (s.tabId === tabId) s.end({ error: `${s.opened ? `tab ${tabId}: ` : ''}${why.message}` });
};

async function live(s, tabId) {
  const now = await settings();
  if (s.over) throw new Error('the call has ended');
  if (!now.enabled) throw off();
  if (!tabId) return;
  const why = dialogs.get(tabId) ?? refusal(await chrome.tabs.get(tabId), now, (await agent()).tabs);
  if (why) throw why;
}

async function target(args, s) {
  const tabId = Number(args.tab);
  const a = await agent();
  if (!a.tabs.includes(tabId) && !s.useMyTabs) throw new Error('that is not one of the agent\'s tabs, and using other tabs is switched off');
  const tab = await chrome.tabs.get(tabId);
  s.tabId = tabId;
  const why = refusal(tab, s, a.tabs) ?? dialogs.get(tabId);
  if (why) throw why;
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
  if ((await approved(tabId, s)).loaderId !== doc.loaderId) throw new Error('the page changed during the call; look again');
}

const world = async (tabId, doc) => (await cdp(tabId, 'Page.createIsolatedWorld', { frameId: doc.id, worldName: 'bwork' })).executionContextId;

async function script(tabId, s, doc, body, byValue = true) {
  const expression = `(()=>{if(!(${allowed})(location.href,${JSON.stringify(s.sites)}))return 'bwork:left';${body}})()`;
  const r = await cdp(tabId, 'Runtime.evaluate', { expression, contextId: await world(tabId, doc), returnByValue: byValue, awaitPromise: true });
  if (r.result?.value === 'bwork:left') { await same(tabId, s, doc); throw new Error('the page changed during the call; look again'); }
  return r;
}

async function run(tabId, s, body) {
  const doc = await approved(tabId, s);
  const r = await script(tabId, s, doc, body).catch(async (e) => { await same(tabId, s, doc); throw e; });
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
  return r.result.value;
}

async function held(tabId, act) {
  const patterns = ['Request', 'Response'].map((requestStage) => ({ urlPattern: '*', resourceType: 'Document', requestStage }));
  await cdp(tabId, 'Network.enable');
  await cdp(tabId, 'Network.setBypassServiceWorker', { bypass: true });
  await cdp(tabId, 'Fetch.enable', { patterns });
  try { return await act(); } finally {
    await cdp(tabId, 'Fetch.disable').catch(() => {});
    await cdp(tabId, 'Network.disable').catch(() => {});
  }
}

const changed = () => new Error('the page changed during the call; look again');

function within(question, ms = 2000) {
  let timer;
  const late = new Promise((_, no) => { timer = setTimeout(() => no(changed()), ms); });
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

const FRAMES = ['IFRAME', 'FRAME', 'OBJECT', 'EMBED', 'FENCEDFRAME'];
const inFrame = () => new Error('that is inside a frame, and frames are not driven');

async function outsideFrames(tabId, objectId) {
  const framed = await on(tabId, objectId, `function(){const w=(this.ownerDocument??this).defaultView;return !!w&&w!==w.top||${JSON.stringify(FRAMES)}.includes(this.nodeName)}`);
  if (framed) throw inFrame();
}

async function clearOfFrames(tabId, doc, [x, y]) {
  const hit = await cdp(tabId, 'DOM.getNodeForLocation', { x: Math.round(x), y: Math.round(y) });
  const { node } = await cdp(tabId, 'DOM.describeNode', { backendNodeId: hit.backendNodeId });
  if (hit.frameId !== doc.id || FRAMES.includes(node.nodeName)) throw inFrame();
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
  await limited(tabId, chrome.debugger.attach({ tabId }, '1.3'));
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
  const url = tab.pendingUrl || tab.url;
  if (!allowed(url, s.sites)) throw blocked(url);
}

async function arrived(tabId, s) {
  const tab = await loaded(tabId, s);
  if (!allowed(tab.url, s.sites)) throw blocked(tab.url);
  await attach(tabId, s);
  const dead = await unloaded(tabId, s);
  if (dead) return `tab ${tabId}: the page did not load <${dead}>`;
  const [title, url] = await run(tabId, s, 'return [document.title,location.href]');
  return `tab ${tabId}: <${url}> title ${quoted(title)}`;
}

const LIB = `const vis=e=>{const r=e.getBoundingClientRect();if(!r.width&&!r.height)return false;const s=getComputedStyle(e);return s.visibility!=='hidden'&&s.display!=='none'};
const find=sel=>{if(!sel.startsWith('text=')){for(const e of document.querySelectorAll(sel))if(vis(e))return e;return null}
const t=sel.slice(5);const act=e=>!!e.closest('a,button,input,select,summary,label,[role=button],[role=link],[role=tab],[role=menuitem]');
const better=(e,o)=>!o||(o.contains(e)||(act(e)&&!act(o)));let exact=null,part=null;const w=document.createTreeWalker(document.documentElement,1);
for(let e=w.nextNode();e;e=w.nextNode()){if(/^(SCRIPT|STYLE|HEAD|TITLE)$/.test(e.tagName)||e.closest('#__bwork'))continue;
const s=(e.tagName==='INPUT'&&/^(button|submit|reset)$/.test(e.type)?e.value:e.textContent||'').trim();
if(s===t){if(better(e,exact)&&vis(e))exact=e}else if(s.includes(t)){if(better(e,part)&&vis(e))part=e}}
return exact||part};`;

const notATarget = (sel, why) => new Error(`${why} ${sel.replace(/\s+/g, ' ').slice(0, 60)}; use CSS, text=Visible text, or ref=N from tab_snapshot`);

async function element(tabId, s, sel) {
  if (!sel) throw new Error('missing target');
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

async function on(tabId, objectId, fn, ...values) {
  const r = await cdp(tabId, 'Runtime.callFunctionOn', { objectId, functionDeclaration: fn, arguments: values.map((value) => ({ value })), returnByValue: true, awaitPromise: true });
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
  return r.result.value;
}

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

const TOOLS = {
  async tabs_list(_, s) {
    const a = await agent();
    const rows = (await chrome.tabs.query({})).filter((t) => a.tabs.includes(t.id) || (s.useMyTabs && allowed(t.url, s.sites)));
    if (!rows.length) return 'no tabs; open one with tab_open';
    return rows.map((t) => `${t.id}\t${a.tabs.includes(t.id) ? 'agent' : 'yours'}\t${allowed(t.url, s.sites) ? `<${t.url}>\ttitle ${quoted(t.title)}` : '(blocked site)'}`).join('\n');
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
    s.opened = true;
    await watch(tab.id);
    await live(s);
    await cdp(tab.id, 'Page.navigate', { url }, silent(), NAVIGATION);
    return arrived(tab.id, s);
  },
  async tab_goto(args, s) {
    if (!allowed(args.url, s.sites)) throw blocked(args.url);
    const tab = await target(args, s);
    s.url = args.url;
    await attach(tab.id, s);
    await live(s, tab.id);
    const { errorText } = await cdp(tab.id, 'Page.navigate', { url: args.url }, silent(), NAVIGATION);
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
  async tab_read(args, s) {
    const tab = await target(args, s);
    await attach(tab.id, s);
    const [title, url, text] = await run(tab.id, s, 'return [document.title,location.href,(document.body?.innerText??"").slice(0,100000)]');
    return `<${url}> title ${quoted(title)}\n${block(text)}`;
  },
  async tab_snapshot(args, s) {
    const tab = await target(args, s);
    await attach(tab.id, s);
    return render((await looking(tab.id, s, () => cdp(tab.id, 'Accessibility.getFullAXTree'))).nodes);
  },
  async tab_click(args, s) {
    const tab = await target(args, s);
    await attach(tab.id, s);
    const { at, doc } = await actionable(tab.id, s, args.target);
    await clearOfFrames(tab.id, doc, at);
    const mouse = async (type) => {
      await within(live(s, tab.id));
      return cdp(tab.id, 'Input.dispatchMouseEvent', { type, x: at[0], y: at[1], button: type === 'mouseMoved' ? 'none' : 'left', clickCount: 1 });
    };
    await input(tab.id, s, doc, async () => {
      await mouse('mouseMoved');
      await within(clearOfFrames(tab.id, doc, at));
      await mouse('mousePressed');
      await mouse('mouseReleased');
    });
    await stayed(tab.id, s);
    return 'clicked';
  },
  async tab_type(args, s) {
    const tab = await target(args, s);
    await attach(tab.id, s);
    const { objectId, doc } = await element(tab.id, s, args.target);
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
      await cdp(tab.id, 'Input.insertText', { text: args.text ?? '' });
    });
    await focusOutsideFrames(tab.id, s).catch((e) => {
      if (e.message === inFrame().message) throw new Error('focus moved into a frame as the text was sent; read the page to see what the field holds');
    });
    return 'typed';
  },
  async tab_select(args, s) {
    const tab = await target(args, s);
    await attach(tab.id, s);
    const { objectId } = await element(tab.id, s, args.target);
    await live(s, tab.id);
    const ok = await on(tab.id, objectId, 'function(v){const o=[...(this.options??[])].find(o=>o.value===v||o.label===v);if(!o)return false;this.value=o.value;this.dispatchEvent(new Event("input",{bubbles:true}));this.dispatchEvent(new Event("change",{bubbles:true}));return true}', args.value ?? '');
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
      await cdp(tab.id, 'Input.dispatchKeyEvent', text ? { type: 'keyDown', ...base, text } : { type: 'rawKeyDown', ...base });
      await within(live(s, tab.id));
      await cdp(tab.id, 'Input.dispatchKeyEvent', { type: 'keyUp', ...base });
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
