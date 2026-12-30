const $ = (id) => document.getElementById(id);

async function show() {
  const s = await chrome.storage.local.get(['enabled', 'sites', 'useMyTabs']);
  $('enabled').checked = !!s.enabled;
  $('useMyTabs').checked = !!s.useMyTabs;
  $('sites').value = (s.sites ?? []).join('\n');
  const saved = await chrome.runtime.sendMessage({ check: s.sites ?? [] });
  note(saved, 'Saved, but allows nothing');
  await status();
}

function note(checked, heading) {
  const flawed = checked.filter((c) => c.flaw).map((c) => `${c.entry} (${c.flaw})`);
  const shared = checked.filter((c) => !c.flaw && c.shared).map((c) => c.entry);
  $('note').textContent = [
    flawed.length ? `${heading}: ${flawed.join('; ')}.` : '',
    shared.length ? `Not one website: ${shared.join(', ')} lets in every site under it.` : '',
  ].filter(Boolean).join('\n');
}

async function status() {
  const { enabled } = await chrome.storage.local.get('enabled');
  const s = await chrome.runtime.sendMessage('status');
  $('status').textContent = !enabled ? 'Off.' : s?.held ? 'Not connected: another browser or profile has the bridge. To use this one, switch that one off, then switch this one off and on.' : s?.connected ? 'On. Connected to bwork.' : `On, but bwork is not reachable: ${s?.lastError ?? ''}`;
}

$('save').addEventListener('click', async () => {
  const typed = $('sites').value.split(/[\s,]+/).map((x) => x.toLowerCase().replace(/^https:\/\//, '').replace(/^((?:http:\/\/)?[^/]*).*$/, '$1')).filter((x) => x && x !== 'http://');
  const checked = await chrome.runtime.sendMessage({ check: typed });
  const sites = checked.filter((c) => !c.flaw).map((c) => c.entry);
  await chrome.storage.local.set({ enabled: $('enabled').checked, sites, useMyTabs: $('useMyTabs').checked });
  $('sites').value = sites.join('\n');
  note(checked, 'Left out, not saved');
  setTimeout(status, 200);
});

async function tabs() {
  const found = await chrome.runtime.sendMessage('agentTabs');
  $('agent').replaceChildren(...(found ?? []).map(({ id, title, url, stopped }) => {
    const item = document.createElement('li');
    const name = document.createElement('div');
    const take = document.createElement('button');
    name.textContent = `Agent tab: ${title || url}`;
    take.textContent = 'Take over this tab';
    take.addEventListener('click', async () => {
      await chrome.runtime.sendMessage({ takeOver: id });
      $('taken').textContent = 'That tab is yours now. Reload it before new windows will open from it; anything typed and not sent goes with a reload.';
      await tabs();
    });
    item.append(name, take);
    if (stopped) {
      const why = document.createElement('small');
      why.textContent = `Stopped a move to ${stopped}: it is not on your list, and this tab is held to it. Take over the tab to go there yourself.`;
      item.append(why);
    }
    return item;
  }));
}

show();
tabs();
setInterval(() => status().catch(() => {}), 700);
