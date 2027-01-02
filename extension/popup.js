const $ = (id) => document.getElementById(id);
const KEPT = ['enabled', 'agreed', 'sites', 'useMyTabs'];
const send = (message) => chrome.runtime.sendMessage(message);
const within = (promise, ms) => Promise.race([promise, new Promise((_, no) => setTimeout(() => no(new Error('no answer yet, so it is not confirmed')), ms))]);
let shown = null;
let turn = 0;
let drawn = 0;
let notice = null;
let driving = 0;
let reachable = true;
let driven = [];
let listed = [];
const REST = 800;
const HINT = 'https only, except on this machine: for plain http elsewhere, write http://. Without a port, only the usual one.';
const usual = ({ entry, flaw, shared, covers }) => !flaw && !shared && covers === `${entry} and every name under it, https only, the usual port`;

function put(id, text) {
  if ($(id).textContent !== text) $(id).textContent = text;
}

function address(url) {
  let at;
  try { at = new URL(url); } catch { return url; }
  if (!['http:', 'https:'].includes(at.protocol)) return url.length > 80 ? `${url.slice(0, 80)}…` : url;
  const host = at.host.length > 64 ? `…${at.host.slice(-64)}` : at.host;
  const rest = `${at.pathname}${at.search}${at.hash}`.replace(/^\/$/, '');
  return `${at.protocol === 'https:' ? '' : 'http://'}${host}${rest.length > 40 ? `${rest.slice(0, 40)}…` : rest}`;
}

function head(dot, power, word) {
  document.querySelector('header').dataset.dot = dot;
  put('power-state', power);
  put('word', word);
}

function now() {
  const idle = driving ? ['Working in a tab of your own', 'It is not one of the agent’s tabs, so it is not listed here.'] : ['Not driving a tab', 'The tab it works in shows here, and you can take it over.'];
  const [title, words, trouble] = notice ?? (driven.length || $('taken').textContent ? [] : idle);
  $('notice').hidden = !title;
  put('notice-title', title ?? '');
  put('notice-words', words ?? '');
  $('retry').hidden = reachable;
  $('now').classList.toggle('stop', !!trouble);
}

let tall = 0;
let waking;
new ResizeObserver(() => {
  const height = $('now').offsetHeight;
  if (!height) return;
  if (tall && height !== tall) {
    document.body.classList.add('resting');
    clearTimeout(waking);
    waking = setTimeout(() => document.body.classList.remove('resting'), REST);
  }
  tall = height;
}).observe($('now'));
document.addEventListener('click', (e) => {
  if (!e.detail || !document.body.classList.contains('resting') || e.target.closest('header')) return;
  e.preventDefault();
  e.stopPropagation();
}, true);

function say(text, bad = false) {
  $('result').textContent = text;
  $('result').className = bad ? 'bad' : '';
}

function confirming(which, yes) {
  if (which === 'tabs') {
    $('tabs-state').hidden = yes;
    $('tabs').hidden = yes;
    $('tabs-confirm').hidden = !yes;
    return;
  }
  $('add').classList.toggle('asked', yes);
  $('preview').hidden = yes;
  $('add-confirm').hidden = !yes;
}

async function render() {
  const mine = ++turn;
  let s, sites, status;
  try {
    s = { enabled: false, sites: [], useMyTabs: false, ...(await chrome.storage.local.get(KEPT)) };
    sites = await send({ check: s.sites });
    status = await send('status');
    s.agreed = s.agreed === status.agreement;
    s.enabled &&= s.agreed;
    s.agreement = status.agreement;
  } catch (e) {
    if (mine < drawn) return;
    drawn = mine;
    shown = null;
    head('off', 'Unknown', '');
    notice = ['Cannot read the settings.', 'What is in effect is unknown.', true];
    reachable = true;
    $('power').textContent = 'Switch off';
    $('power').hidden = false;
    $('power').removeAttribute('aria-busy');
    now();
    return;
  }
  if (mine < drawn) return;
  drawn = mine;
  const before = shown;
  shown = s;
  driving = Number(status.driving);
  reachable = !(s.enabled && !status.connected && !status.mismatch);
  $('retry').textContent = status.held ? 'Try here again' : 'Retry bwork';
  put('build', `build ${status.build}`);
  $('brand').hidden = !s.agreed;
  if (!s.enabled) {
    head('off', 'OFF', s.agreed ? '' : 'Bloodwork bridge');
    notice = ['The agent gets nothing', 'Your sites stay on the list for when you switch on.'];
  } else if (status.held || status.mismatch || !status.connected) {
    head('trouble', 'ON', 'Not connected');
    notice = status.held ? ['Not connected', 'Another browser, profile or extension copy has the bridge. Switch it off first.', true]
      : status.mismatch ? ['Refusing every call', `${status.mismatch}.`, true]
        : status.lastError.startsWith('waiting') ? ['Waiting for bwork', '', true]
          : ['bwork is not reachable', status.lastError, true];
  } else {
    head('on', 'ON', driving > 1 ? `Driving ${driving} tabs` : driving ? 'Driving a tab' : 'Connected');
    notice = null;
  }
  $('power').textContent = s.enabled ? 'Switch off' : 'Switch on';
  $('power').hidden = !s.agreed;
  $('power').removeAttribute('aria-busy');
  $('agree').removeAttribute('aria-busy');
  $('agreement-part').hidden = s.agreed;
  $('now').hidden = !s.agreed;
  $('open-chip').hidden = !(s.enabled && s.useMyTabs);
  const reach = !s.useMyTabs ? 'Closed. It sees only tabs it opened.'
    : `OPEN. It can list, read, click and type in any tab you have on the sites above, signed in as you.${s.enabled ? '' : ' It will as soon as you switch on.'}`;
  put('tabs-state', reach);
  $('tabs-state').className = s.useMyTabs ? 'warn' : '';
  $('tabs').textContent = s.useMyTabs ? 'Close them' : 'Open…';
  $('tabs').removeAttribute('aria-busy');
  if (before && before.useMyTabs !== s.useMyTabs) confirming('tabs', false);
  list(sites);
  now();
}

function hint() {
  if ($('new').value.trim()) return;
  const plain = listed.filter(usual).length;
  put('preview', !plain ? HINT : plain < listed.length ? 'Unless noted: every name under it, https only, the usual port.' : `${plain === 1 ? 'With' : 'Each with'} every name under it, https only, the usual port.`);
}

function list(sites) {
  const key = JSON.stringify(sites);
  if ($('sites').dataset.key === key) return;
  $('sites').dataset.key = key;
  const held = $('sites').contains(document.activeElement);
  listed = sites;
  document.querySelector('label[for=new]').textContent = `Sites it may open${sites.length > 1 ? ` (${sites.length})` : ''}`;
  const wide = (site) => !!(site.flaw || site.shared);
  $('sites').replaceChildren(...[...sites].sort((a, b) => wide(b) - wide(a)).map((site) => {
    const { entry, flaw, shared, covers } = site;
    const item = document.createElement('li');
    const words = document.createElement('span');
    const name = document.createElement('b');
    const remove = document.createElement('button');
    name.textContent = entry;
    words.append(name);
    if (!usual(site)) {
      const note = document.createElement('small');
      note.textContent = flaw ? `Allows nothing: ${flaw}` : shared ? `Not one website: ${covers}` : covers;
      if (shared) note.className = 'warn';
      words.append(note);
    }
    if (flaw) item.className = 'dead';
    remove.textContent = 'Remove';
    remove.className = 'quiet';
    remove.setAttribute('aria-label', `Remove ${entry}`);
    single(remove, () => {
      remove.setAttribute('aria-busy', 'true');
      change({ remove: entry }, `Removed ${entry}.`);
    });
    item.append(words, remove);
    return item;
  }));
  if (!sites.length) {
    const none = document.createElement('li');
    none.textContent = 'None. It can open nothing.';
    $('sites').append(none);
  }
  hint();
  if (held) $('new').focus();
}

async function change(op, done) {
  say('Saving…');
  let reply;
  try { reply = await within(send({ change: op }), 5000); } catch (e) { reply = { error: e.message }; }
  if (reply?.ok) say(done);
  else say(`NOT saved: ${reply?.error ?? 'no answer'}. This popup shows what is stored.`, true);
  await render();
  return !!reply?.ok;
}

async function preview() {
  const text = $('new').value;
  $('draft').textContent = text.trim() ? 'Not added yet: not in effect' : '';
  if (!text.trim()) return hint();
  const found = await send({ parse: text });
  if ($('new').value !== text) return;
  $('preview').textContent = found.map((c) => (c.flaw ? `${c.entry}: ${c.flaw}` : `${c.shared ? 'Not one website. ' : ''}Would cover ${c.covers}`)).join('\n');
}

function typed() {
  confirming('add', false);
  chrome.storage.local.set({ draft: $('new').value }).catch(() => say('What you type cannot be kept if this closes.', true));
  preview();
}

async function add(anyway) {
  const text = $('new').value;
  if (!text.trim() || $('add').getAttribute('aria-busy')) return;
  $('add').setAttribute('aria-busy', 'true');
  let found;
  try { found = await within(send({ parse: text }), 5000); } catch (e) {
    return say(`NOT saved: ${e.message}.`, true);
  } finally { $('add').removeAttribute('aria-busy'); }
  const good = found.filter((c) => !c.flaw);
  const bad = found.filter((c) => c.flaw);
  const left = bad.map((c) => `${c.entry} (${c.flaw})`).join('; ');
  if (!good.length) return say(`Not added: ${left || 'there is no site in that'}.`, true);
  const shared = good.filter((c) => c.shared).map((c) => c.entry);
  if (shared.length && !anyway) {
    $('add-ask').textContent = `${shared.join(', ')} is not one website: every site under it would be allowed.`;
    confirming('add', true);
    $('add-no').focus();
    return;
  }
  confirming('add', false);
  $('add').setAttribute('aria-busy', 'true');
  const names = good.map((c) => c.entry);
  const already = names.every((n) => shown?.sites.includes(n));
  const saved = await change({ add: names }, `${already ? 'Already listed' : 'Added'}: ${names.join(', ')}.${bad.length ? `\nNot added: ${left}.` : ''}`);
  $('add').removeAttribute('aria-busy');
  if (!saved) return;
  if ($('new').value === text) $('new').value = bad.map((c) => c.entry).join(' ');
  typed();
}

let offered = null;

async function files() {
  const { upload, sent = [] } = await chrome.storage.local.get(['upload', 'sent']);
  const state = upload ? `Any file in ${upload.path}, to any listed site.` : 'None. It cannot send a file.';
  if ($('files-state').textContent !== state) $('files-state').textContent = state;
  $('files-state').className = upload ? 'warn' : '';
  $('files').textContent = upload ? 'Turn off' : 'Choose…';
  $('files').removeAttribute('aria-busy');
  const key = JSON.stringify(sent);
  if ($('sent').dataset.key === key) return;
  $('sent').dataset.key = key;
  $('sent').hidden = !sent.length;
  $('sent-list').replaceChildren(...sent.map(({ name, site, at, unsure }) => {
    const item = document.createElement('li');
    const words = document.createElement('small');
    words.textContent = `${name} ${unsure ? 'may have been given ' : ''}to ${site}, ${new Date(at).toLocaleString()}`;
    item.append(words);
    return item;
  }));
}

function picking(yes) {
  offered = null;
  $('files-pick').hidden = !yes;
  $('files-confirm').hidden = true;
  $('files-form').hidden = false;
  $('files-state').hidden = false;
  $('files').hidden = false;
  $('files').setAttribute('aria-expanded', String(yes));
  if (yes) $('folder').focus();
}

async function checkFolder() {
  if (!$('folder').value.trim()) return;
  $('files-check').setAttribute('aria-busy', 'true');
  let found;
  try { found = await within(send({ folder: $('folder').value }), 12000); } catch (e) { found = { error: e.message }; }
  $('files-check').removeAttribute('aria-busy');
  if (found.error) return say(`Folder not set: ${found.error}.`, true);
  offered = found;
  $('files-ask').textContent = `The agent could send any file in ${found.path} to any listed site, including when a page asks it to.`;
  $('files-form').hidden = true;
  $('files-state').hidden = true;
  $('files').hidden = true;
  $('files-confirm').hidden = false;
  $('files-no').focus();
}

const single = (button, act) => button.addEventListener('click', (e) => {
  if (e.detail > 1) return;
  act(e);
});
const once = (id, act) => single($(id), act);

async function tabs() {
  const found = (await send('agentTabs')) ?? [];
  const key = JSON.stringify(found);
  if ($('agent').dataset.key === key) return;
  $('agent').dataset.key = key;
  driven = found;
  $('agent').replaceChildren(...[...found].reverse().map(({ id, title, url, stopped }) => {
    const item = document.createElement('li');
    const words = document.createElement('div');
    const name = document.createElement('b');
    const at = document.createElement('small');
    const take = document.createElement('button');
    if (stopped) {
      item.className = 'stop';
      name.textContent = `Stopped a move to ${address(stopped)}`;
      at.textContent = 'It is not on your list, and this tab is held to it. Take over the tab to go there yourself.';
    } else {
      name.textContent = title || address(url);
      if (title) name.className = 'title';
      at.textContent = address(url);
    }
    words.append(name, at);
    if (stopped && found.length > 1) {
      const which = document.createElement('small');
      which.textContent = `In the tab at ${address(url)}`;
      words.append(which);
    }
    take.textContent = 'Take over';
    take.className = 'quiet';
    take.setAttribute('aria-label', `Take over this tab: ${title || url}`);
    single(take, async () => {
      take.setAttribute('aria-busy', 'true');
      $('taken').textContent = 'That tab is yours now. Reload it before new windows will open from it; anything typed and not sent goes with a reload.';
      await send({ takeOver: id });
      await tabs();
    });
    item.append(words, take);
    return item;
  }));
  now();
}

once('power', () => {
  const power = $('power');
  if (power.getAttribute('aria-busy') || power.getAttribute('aria-disabled')) return;
  const enabled = shown ? !shown.enabled : false;
  power.setAttribute('aria-busy', 'true');
  if (!enabled) {
    power.setAttribute('aria-disabled', 'true');
    setTimeout(() => power.removeAttribute('aria-disabled'), REST);
  }
  change({ enabled }, enabled ? 'Switched on.' : 'Switched off.');
});
once('agree', () => {
  if (!shown || $('agree').getAttribute('aria-busy')) return;
  $('agree').setAttribute('aria-busy', 'true');
  change({ enabled: true, agreed: shown.agreement }, 'Switched on.');
});
once('tabs', () => {
  if (!shown) return;
  if (!shown.useMyTabs) {
    confirming('tabs', true);
    $('tabs-no').focus();
    return;
  }
  $('tabs').setAttribute('aria-busy', 'true');
  change({ useMyTabs: false }, 'Your tabs are closed to it.');
});
once('tabs-no', () => { confirming('tabs', false); $('tabs').focus(); });
once('tabs-yes', () => {
  confirming('tabs', false);
  $('tabs').focus();
  $('tabs').setAttribute('aria-busy', 'true');
  change({ useMyTabs: true }, 'Your tabs are open to it.');
});
once('retry', async () => {
  say('Trying…');
  await send('reconnect');
  setTimeout(async () => { await render(); say(''); }, 300);
});
once('files', async () => {
  const { upload } = await chrome.storage.local.get('upload');
  if (!upload) return picking($('files-pick').hidden);
  $('files').setAttribute('aria-busy', 'true');
  await change({ upload: null }, 'It can no longer send files.');
  await files();
});
once('files-no', () => { picking(false); $('files').focus(); });
once('files-yes', async () => {
  const chosen = offered;
  picking(false);
  $('files').focus();
  if (chosen) await change({ upload: chosen }, 'Upload folder set.');
  await files();
});
$('files-form').addEventListener('submit', (e) => { e.preventDefault(); checkFolder(); });
once('add-no', () => { confirming('add', false); $('new').focus(); });
once('add-yes', () => { $('new').focus(); add(true); });
$('form').addEventListener('submit', (e) => { e.preventDefault(); add(false); });
$('new').addEventListener('input', typed);
chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== 'local') return;
  if (KEPT.some((key) => key in changes)) render();
  if (changes.upload || changes.sent) files();
  if (changes.draft && document.activeElement !== $('new')) {
    $('new').value = changes.draft.newValue ?? '';
    preview();
  }
});

(async () => {
  const { draft } = await chrome.storage.local.get('draft').catch(() => ({}));
  if (draft && !$('new').value) $('new').value = draft;
  await render();
  await Promise.all([preview(), tabs(), files()]);
  setInterval(() => { render(); tabs(); }, 700);
})();
