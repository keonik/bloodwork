// How each tool reads a page's text, takes its snapshot and clicks the Count button: the calls an
// agent would make. `open` returns those three for the catalog page.
export async function open(tool, client, url) {
  const call = client.call;
  if (tool === 'bwork') {
    const tab = (await call('tab_open', { url })).match(/tab (\d+)/)[1];
    return { read: () => call('tab_read', { tab }), snapshot: () => call('tab_snapshot', { tab }), click: () => call('tab_click', { tab, target: '#count' }) };
  }
  if (tool.startsWith('playwright')) {
    await call('browser_navigate', { url });
    const snapshot = () => call('browser_snapshot');
    const target = (await snapshot()).match(/button "Count" \[ref=(\w+)\]/)[1];
    // It has no page-text tool; page script is how text is read.
    return { read: () => call('browser_evaluate', { function: '() => document.body.innerText' }), snapshot, click: () => call('browser_click', { target, element: 'Count button' }) };
  }
  if (tool === 'devtools') {
    const pageId = Number((await call('new_page', { url })).match(/(\d+): Catalog/)[1]);
    const snapshot = () => call('take_snapshot', { pageId });
    const uid = (await snapshot()).match(/uid=(\S+) button "Count"/)[1];
    return { read: () => call('evaluate_script', { pageId, function: '() => document.body.innerText' }), snapshot, click: () => call('click', { pageId, uid }) };
  }
  const exec = (code) => call('browser_exec', { code });
  await exec(`new_tab(${JSON.stringify(url)}); wait_for_load()`);
  return {
    read: () => exec('print(js("document.body.innerText"))'),
    // Its guide says to read the accessibility tree through raw CDP and filter it in Python.
    snapshot: () => exec('for n in cdp("Accessibility.getFullAXTree")["nodes"]:\n    role = n.get("role", {}).get("value")\n    if not n.get("ignored") and role not in ("generic", "none", "InlineTextBox"):\n        print(role, n.get("name", {}).get("value", ""), n.get("backendDOMNodeId", ""))'),
    click: () => exec('x, y = js("(()=>{const r=document.querySelector(\'#count\').getBoundingClientRect();return [r.x+r.width/2,r.y+r.height/2]})()")\nclick_at_xy(x, y)'),
  };
}
