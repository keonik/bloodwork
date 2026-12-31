const $ = (id) => document.getElementById(id);
const KEPT = ['enabled', 'agreed', 'sites', 'useMyTabs'];
const send = (message) => chrome.runtime.sendMessage(message);
const within = (promise, ms) => Promise.race([promise, new Promise((_, no) => setTimeout(() => no(new Error('no answer yet, so it is not confirmed')), ms))]);
let shown = null;
let turn = 0;
let drawn = 0;

function say(text, bad = false) {
  $('result').textContent = text;
  $('result').className = bad ? 'bad' : '';
}

function confirming(which, yes) {
  const [rest, ask] = which === 'tabs' ? [$('tabs-rest'), $('tabs-confirm')] : [$('form'), $('add-confirm')];
  rest.classList.toggle('off', yes);
  ask.classList.toggle('off', !yes);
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
    $('state').textContent = 'Cannot read the settings. What is in effect is unknown.';
    $('power').textContent = 'Switch off';
    $('power').removeAttribute('aria-busy');
    return;
  }
  if (mine < drawn) return;
  drawn = mine;
  const before = shown;
  shown = s;
  const unreachable = s.enabled && !status.connected && !status.mismatch;
  $('retry').textContent = status.held ? 'Try here again' : 'Retry bwork';
  $('build').textContent = `build ${status.build}`;
  const state = !s.enabled ? 'OFF. The agent gets nothing.' : status.held ? 'ON, NOT connected: another browser, profile or extension copy has the bridge. Switch it off first.' : status.mismatch ? `ON, but refusing every call: ${status.mismatch}.` : status.connected ? `ON. Connected to bwork${status.driving ? ', driving a tab' : ''}.` : status.lastError.startsWith('waiting') ? 'ON. Waiting for bwork.' : `ON, but bwork is not reachable: ${status.lastError}`;
  if ($('state').textContent !== state) $('state').textContent = state;
  $('power').textContent = s.enabled ? 'Switch off' : s.agreed ? 'Switch on' : 'Agree and switch on';
  $('agreement').hidden = s.agreed;
  $('power').removeAttribute('aria-busy');
  $('retry').classList.toggle('off', !unreachable);
  const reach = !s.useMyTabs ? 'Closed. It sees only tabs it opened.'
    : `OPEN. It can list, read, click and type in any tab you have on the sites below, signed in as you.${s.enabled ? '' : ' It will as soon as you switch on.'}`;
  if ($('tabs-state').textContent !== reach) $('tabs-state').textContent = reach;
  $('tabs-state').className = s.useMyTabs ? 'warn' : '';
  $('tabs').textContent = s.useMyTabs ? 'Close them' : 'Open…';
  $('tabs').removeAttribute('aria-busy');
  if (before && before.useMyTabs !== s.useMyTabs) confirming('tabs', false);
  list(sites);
}

function list(sites) {
  const key = JSON.stringify(sites);
  if ($('sites').dataset.key === key) return;
  $('sites').dataset.key = key;
  const held = $('sites').contains(document.activeElement);
  $('sites').replaceChildren(...sites.map(({ entry, flaw, shared, covers }) => {
    const item = document.createElement('li');
    const words = document.createElement('span');
    const name = document.createElement('b');
    const note = document.createElement('small');
    const remove = document.createElement('button');
    name.textContent = entry;
    note.textContent = flaw ? `Allows nothing: ${flaw}` : shared ? `Not one website: ${covers}` : covers;
    if (flaw) item.className = 'dead';
    if (shared) note.className = 'warn';
    remove.textContent = 'Remove';
    remove.className = 'quiet';
    remove.setAttribute('aria-label', `Remove ${entry}`);
    remove.addEventListener('click', () => {
      remove.setAttribute('aria-busy', 'true');
      change({ remove: entry }, `Removed ${entry}.`);
    });
    words.append(name, note);
    item.append(words, remove);
    return item;
  }));
  if (!sites.length) {
    const none = document.createElement('li');
    none.textContent = 'None. It can open nothing.';
    $('sites').append(none);
  }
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
  const found = await send({ parse: text });
  if ($('new').value !== text) return;
  $('preview').textContent = !text.trim() ? 'https only, except on this machine: for plain http elsewhere, write http://. Without a port, only the usual one.' : found.map((c) => (c.flaw ? `${c.entry}: ${c.flaw}` : `${c.shared ? 'Not one website. ' : ''}Would cover ${c.covers}`)).join('\n');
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
  $('files-now').hidden = false;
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
  $('files-now').hidden = true;
  $('files-confirm').hidden = false;
  $('files-no').focus();
}

const once = (id, act) => $(id).addEventListener('click', (e) => {
  if (e.detail > 1) return;
  act(e);
});

async function tabs() {
  const found = (await send('agentTabs')) ?? [];
  const key = JSON.stringify(found);
  if ($('agent').dataset.key === key) return;
  $('agent').dataset.key = key;
  $('h-agent').parentElement.hidden = !found.length && !$('taken').textContent;
  $('agent').replaceChildren(...found.map(({ id, title, url, stopped }) => {
    const item = document.createElement('li');
    const words = document.createElement('span');
    const name = document.createElement('b');
    const take = document.createElement('button');
    name.textContent = title || url;
    take.textContent = 'Take over this tab';
    take.className = 'quiet';
    take.setAttribute('aria-label', `Take over this tab: ${title || url}`);
    take.addEventListener('click', async () => {
      take.setAttribute('aria-busy', 'true');
      $('taken').textContent = 'That tab is yours now. Reload it before new windows will open from it; anything typed and not sent goes with a reload.';
      await send({ takeOver: id });
      await tabs();
    });
    const at = document.createElement('small');
    at.textContent = url;
    words.append(name, at);
    if (stopped) {
      const why = document.createElement('small');
      why.className = 'warn';
      why.textContent = `Stopped a move to ${stopped}: it is not on your list, and this tab is held to it. Take over the tab to go there yourself.`;
      words.append(why);
    }
    item.append(words, take);
    return item;
  }));
}

once('power', () => {
  if ($('power').getAttribute('aria-busy')) return;
  const enabled = shown ? !shown.enabled : false;
  $('power').setAttribute('aria-busy', 'true');
  change({ enabled, ...(enabled && !shown.agreed && { agreed: shown.agreement }) }, enabled ? 'Switched on.' : 'Switched off.');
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
  await Promise.all([render(), preview(), tabs(), files()]);
  setInterval(() => { render(); tabs(); }, 700);
})();
