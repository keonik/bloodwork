const $ = (id) => document.getElementById(id);

async function show() {
  const s = await chrome.storage.local.get(['enabled', 'sites', 'useMyTabs']);
  $('enabled').checked = !!s.enabled;
  $('useMyTabs').checked = !!s.useMyTabs;
  $('sites').value = (s.sites ?? []).join('\n');
  await status();
}

async function status() {
  const { enabled } = await chrome.storage.local.get('enabled');
  const s = await chrome.runtime.sendMessage('status');
  $('status').textContent = !enabled ? 'Off.' : s?.connected ? (s.hostVersion && s.hostVersion !== s.version ? `On, but bwork is ${s.hostVersion} and this extension is ${s.version}: reload it at chrome://extensions.` : 'On. Connected to bwork.') : `On, but bwork is not reachable: ${s?.lastError ?? ''}`;
}

$('save').addEventListener('click', async () => {
  const sites = $('sites').value.split(/\s+/).map((x) => x.trim().toLowerCase().replace(/^https:\/\//, '').replace(/^((?:http:\/\/)?[^/]*).*$/, '$1')).filter((x) => x && x !== 'http://');
  await chrome.storage.local.set({ enabled: $('enabled').checked, sites, useMyTabs: $('useMyTabs').checked });
  $('sites').value = sites.join('\n');
  setTimeout(status, 200);
});

show();
