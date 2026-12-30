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
  $('status').textContent = !enabled ? 'Off.' : s?.connected ? 'On. Connected to bwork.' : `On, but bwork is not reachable: ${s?.lastError ?? ''}`;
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

show();
