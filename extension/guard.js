const SANDBOX = 'sandbox allow-scripts allow-same-origin allow-forms allow-modals allow-downloads allow-pointer-lock allow-presentation allow-orientation-lock allow-top-navigation allow-storage-access-by-user-activation';
const PATTERNS = ['Request', 'Response'].map((requestStage) => ({ urlPattern: '*', resourceType: 'Document', requestStage }));
const guards = new Map();
let ruling = Promise.resolve();

const unguarded = () => ({ top: null, holding: null, ready: null, stops: [], opens: [], last: null });

function rule() {
  ruling = ruling.catch(() => {}).then(() => {
    const tabIds = [...guards.keys()];
    const action = { type: 'modifyHeaders', responseHeaders: [{ header: 'content-security-policy', operation: 'append', value: SANDBOX }] };
    return chrome.declarativeNetRequest.updateSessionRules({ removeRuleIds: [1], addRules: tabIds.length ? [{ id: 1, priority: 1, action, condition: { tabIds, resourceTypes: ['main_frame'] } }] : [] });
  });
  return ruling;
}

async function arm(tabId, g) {
  await watch(tabId);
  await rule();
  const [set] = await chrome.declarativeNetRequest.getSessionRules();
  if (!set?.condition.tabIds.includes(tabId)) throw new Error('this tab could not be held to the allow list, so it is not used');
  g.top = (await chrome.debugger.getTargets()).find((t) => t.tabId === tabId)?.id ?? null;
  await cdp(tabId, 'Network.enable');
  await cdp(tabId, 'Network.setBypassServiceWorker', { bypass: true });
  await cdp(tabId, 'Fetch.enable', { patterns: PATTERNS });
  await cdp(tabId, 'Log.enable');
  await cdp(tabId, 'Page.setInterceptFileChooserDialog', { enabled: false });
}

function guard(tabId) {
  const g = guards.get(tabId) ?? unguarded();
  guards.set(tabId, g);
  g.ready ??= arm(tabId, g).catch((e) => { g.ready = null; throw e; });
  return g.ready;
}

function unguard(...tabIds) {
  for (const tabId of tabIds) guards.delete(tabId);
  rule().catch(() => {});
}

async function decide(tabId, g, { requestId, request, frameId, responseStatusCode, responseErrorReason }) {
  const asked = responseStatusCode === undefined && responseErrorReason === undefined;
  const stopped = asked && (!g.top || frameId === g.top) && !allowed(request.url, (await settings()).sites);
  if (stopped) {
    g.stops.push({ url: request.url, at: Date.now() });
    g.last = request.url;
  }
  await chrome.debugger.sendCommand({ tabId }, stopped ? 'Fetch.failRequest' : 'Fetch.continueRequest', { requestId, ...(stopped && { errorReason: 'Aborted' }) }).catch(() => {});
}

async function judge(tabId) {
  const g = guards.get(tabId);
  if (!g?.holding) return;
  const waiting = g.holding;
  g.holding = null;
  for (const paused of waiting) await decide(tabId, g, paused);
}

async function restore() {
  if (!(await settings()).enabled) return;
  const { tabs } = await agent();
  for (const tabId of tabs) if (!guards.has(tabId)) guards.set(tabId, unguarded());
  await Promise.all(tabs.map((tabId) => guard(tabId).catch(() => {})));
}

chrome.debugger.onEvent.addListener(async ({ tabId }, method, params) => {
  if (method === 'Fetch.requestPaused') {
    if (!guards.has(tabId) && (await agent()).tabs.includes(tabId) && (await settings()).enabled) guard(tabId).catch(() => {});
    const g = guards.get(tabId);
    if (!g) return;
    if (g.holding) g.holding.push(params);
    else await decide(tabId, g, params);
  }
  if (method === 'Page.fileChooserOpened') choosers.get(tabId)?.(params);
  if (method === 'Log.entryAdded') {
    const address = params.entry.text.match(/^Blocked opening '(.*?)' in a new window/)?.[1];
    if (address !== undefined) guards.get(tabId)?.opens.push({ url: address, at: Date.now() });
  }
});

const short = (url) => line(url).slice(0, 300);
const moved = (url) => `the page tried to move to <${short(url)}>, and was stopped before the request was sent`;
const opened = (url, sites) => `the page tried to open a new window, which a tab of yours cannot do${url ? `: <${short(url)}> (${allowed(url, sites) ? 'on the list: use tab_goto' : 'not on the list'})` : ', with no address to give'}`;

function news(tabId, sites) {
  const g = guards.get(tabId);
  if (!g) return '';
  return [...g.stops.splice(0).map((x) => moved(x.url)), ...g.opens.splice(0).map((x) => opened(x.url, sites))].map((text) => `bwork: ${text}\n`).join('');
}

function halted(tabId, s) {
  const g = guards.get(tabId);
  const hit = g?.stops.find((x) => x.at >= s.from);
  if (!hit) return;
  g.stops.splice(g.stops.indexOf(hit), 1);
  throw new Error(`${blocked(hit.url).message}. ${moved(hit.url)}`);
}

async function leave(tabId, group) {
  for (let tries = 0; tries < 300; tries++) {
    const tab = await chrome.tabs.get(tabId).catch(() => null);
    if (!tab || tab.groupId !== group) return;
    if (await chrome.tabs.ungroup(tabId).then(() => true, () => false)) return;
    await new Promise((ok) => setTimeout(ok, 200));
  }
}

async function takeOver(tabId) {
  const mine = await locked(async () => {
    const a = await agent();
    if (!a.tabs.includes(tabId)) return false;
    const group = a.home[tabId]?.group;
    delete a.home[tabId];
    await chrome.storage.session.set({ tabs: a.tabs.filter((t) => t !== tabId), home: a.home });
    return { group };
  });
  if (!mine) return;
  stop(tabId, new Error('the person at this browser has taken over this tab'));
  unguard(tabId);
  dialogs.delete(tabId);
  if (attached.delete(tabId)) {
    await indicate(tabId).catch(() => {});
    await chrome.debugger.detach({ tabId }).catch(() => {});
  }
  leave(tabId, mine.group);
  await badge();
}

async function strayed(tabId) {
  const home = (await agent()).home[tabId];
  if (!home) return;
  const tab = await chrome.tabs.get(tabId).catch(() => null);
  if (tab && (tab.windowId !== home.window || tab.groupId !== home.group)) await takeOver(tabId);
}

chrome.tabs.onUpdated.addListener((tabId, { groupId }) => { if (groupId !== undefined) strayed(tabId); });
chrome.tabs.onAttached.addListener((tabId) => strayed(tabId));

const agentTabs = async () => Promise.all((await agent()).tabs.map(async (id) => {
  const tab = await chrome.tabs.get(id).catch(() => null);
  return tab && { id, title: tab.title ?? '', url: tab.url ?? 'address not shown', stopped: guards.get(id)?.last ?? null };
})).then((found) => found.filter(Boolean));
