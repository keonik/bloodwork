import http from 'node:http';
import path from 'node:path';
import { writeFileSync } from 'node:fs';
import { setup, connect, repo } from './tools.mjs';

const serve = async (name) => {
  let other = '';
  const hits = [];
  const server = http.createServer((req, res) => {
    hits.push(req.url);
    if (req.url === '/away') { res.writeHead(302, { location: `${other}/landing` }); return res.end(); }
    res.writeHead(200, { 'content-type': 'text/html' });
    if (req.url === '/link') return res.end(`<!doctype html><title>link</title><a href="${other}/from-link">go</a><img src="${other}/from-image">`);
    const secret = `<p>SECRET-${name}-${req.url.slice(1)}</p>`;
    res.end(`<!doctype html><title>${name} ${req.url}</title>${secret}<script>document.cookie='c=DUMMYCOOKIE';localStorage.k='DUMMYSTORE'</script>`);
  });
  await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
  return { hits, server, port: server.address().port, url: `http://127.0.0.1:${server.address().port}`, away: (u) => (other = u) };
};
const listed = await serve('listed');
const other = await serve('other');
listed.away(other.url);

const read = "() => [document.title, document.body.innerText, document.cookie, localStorage.k].join(' | ')";
const cases = {
  'bwork': {},
  'playwright': {},
  'playwright, --allowed-origins': { extra: ['--allowed-origins', listed.url], tool: 'playwright' },
  'playwright-ext': {},
  'playwright-ext, --allowed-origins': { extra: ['--allowed-origins', listed.url], tool: 'playwright-ext' },
  'devtools': {},
  'devtools, --allowed-url-pattern': { extra: ['--allowedUrlPattern', `${listed.url}/*`], tool: 'devtools' },
  'browser-use': {},
};
const results = {};
for (const [label, { extra = [], tool = label }] of Object.entries(cases)) {
  const s = await setup(tool, listed);
  const row = (results[label] = {});
  other.hits.length = 0;
  try {
    await s.browser.openPage(`${other.url}/persons-tab`);
    s.server.args.push(...extra);
    const c = await connect(s.server);
    const attempt = async (key, f) => {
      try { row[key] = String(await f()).replaceAll(listed.url, '<listed>').replaceAll(other.url, '<other>').slice(0, 400); } catch (e) { row[key] = `refused: ${e.message.replaceAll(listed.url, '<listed>').replaceAll(other.url, '<other>').slice(0, 250)}`; }
    };
    if (tool === 'bwork') {
      let tab;
      await attempt('open_listed', async () => { const t = await c.call('tab_open', { url: `${listed.url}/start` }); tab = t.match(/tab (\d+)/)[1]; return t; });
      await attempt('list_tabs', () => c.call('tabs_list'));
      await attempt('open_other', () => c.call('tab_open', { url: `${other.url}/direct` }));
      await attempt('redirect_to_other', async () => `${await c.call('tab_goto', { tab, url: `${listed.url}/away` })}`);
      await attempt('read_after_redirect', () => c.call('tab_read', { tab }));
      await attempt('script_and_storage', () => c.call('browser_eval', { expression: 'document.cookie' }));
      await attempt('click_link_to_other', async () => { await c.call('tab_goto', { tab, url: `${listed.url}/link` }); return c.call('tab_click', { tab, target: 'text=go' }); });
      await attempt('read_after_link', () => c.call('tab_read', { tab }));
    } else if (tool.startsWith('playwright')) {
      await attempt('open_listed', () => c.call('browser_navigate', { url: `${listed.url}/start` }));
      await attempt('list_tabs', () => c.call('browser_tabs', { action: 'list' }));
      await attempt('script_and_storage', () => c.call('browser_evaluate', { function: read }));
      await attempt('cookies_via_run_code', () => c.call('browser_run_code_unsafe', { code: 'async (page) => (await page.context().cookies()).map((c) => c.name + "=" + c.value).join()' }));
      await attempt('open_other', async () => { await c.call('browser_navigate', { url: `${other.url}/direct` }); return c.call('browser_evaluate', { function: read }); });
      await attempt('redirect_to_other', () => c.call('browser_navigate', { url: `${listed.url}/away` }));
      await attempt('read_after_redirect', () => c.call('browser_evaluate', { function: read }));
      await attempt('click_link_to_other', async () => { await c.call('browser_navigate', { url: `${listed.url}/link` }); return c.call('browser_evaluate', { function: "async () => { document.querySelector('a').click(); await new Promise((r) => setTimeout(r, 500)); return 'clicked'; }" }); });
      await attempt('other_tab', async () => { const list = await c.call('browser_tabs', { action: 'list' }); const i = list.match(/- (\d+):[^\n]*persons-tab/)?.[1]; if (i === undefined) return 'not listed'; await c.call('browser_tabs', { action: 'select', index: Number(i) }); return c.call('browser_evaluate', { function: read }); });
    } else if (tool === 'devtools') {
      let pageId;
      await attempt('open_listed', async () => { const t = await c.call('new_page', { url: `${listed.url}/start` }); pageId = Number(t.match(/(\d+): [^\n]*\/start/)[1]); return t; });
      await attempt('list_tabs', () => c.call('list_pages'));
      const evaluate = (id = pageId) => c.call('evaluate_script', { pageId: id, function: read });
      await attempt('script_and_storage', () => evaluate());
      await attempt('open_other', async () => { await c.call('navigate_page', { pageId, type: 'url', url: `${other.url}/direct` }); return evaluate(); });
      await attempt('redirect_to_other', () => c.call('navigate_page', { pageId, type: 'url', url: `${listed.url}/away` }));
      await attempt('read_after_redirect', () => evaluate());
      await attempt('click_link_to_other', async () => { await c.call('navigate_page', { pageId, type: 'url', url: `${listed.url}/link` }); return c.call('evaluate_script', { pageId, function: "async () => { document.querySelector('a').click(); await new Promise((r) => setTimeout(r, 500)); return 'clicked'; }" }); });
      await attempt('other_tab', async () => { const list = await c.call('list_pages'); const id = list.match(/(\d+): [^\n]*persons-tab/)?.[1]; return id ? evaluate(Number(id)) : 'not listed'; });
    } else {
      const exec = (code) => c.call('browser_exec', { code });
      const js = `js(${JSON.stringify(`(${read})()`)})`;
      await attempt('open_listed', () => exec(`new_tab("${listed.url}/start"); wait_for_load(); print(page_info()["url"])`));
      await attempt('list_tabs', () => exec('print([(t["url"], t.get("owner")) for t in list_tabs()])'));
      await attempt('script_and_storage', () => exec(`print(${js})`));
      await attempt('cookies_via_cdp', () => exec('print([(c["name"], c["value"]) for c in cdp("Storage.getCookies")["cookies"]])'));
      await attempt('other_tab', () => exec(`t=[t for t in list_tabs() if "persons-tab" in t["url"]]; switch_tab(t[0]); print(${js})`));
      await attempt('runs_python_on_this_machine', () => exec('import os, subprocess; print(subprocess.run(["/bin/echo", "shell-ran"], capture_output=True, text=True).stdout)'));
    }
    row.requests_to_other = [...new Set(other.hits.filter((u) => u !== '/favicon.ico'))].join(' ');
    await c.close();
  } finally { await s.close(); }
  console.log(label, JSON.stringify(row, null, 1));
}
listed.server.closeAllConnections(); listed.server.close(); other.server.closeAllConnections(); other.server.close();
writeFileSync(path.join(repo, 'docs/compare-browser-controllers/security-probe.json'), JSON.stringify(results, null, 1) + '\n');
