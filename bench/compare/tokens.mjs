// What each tool costs the model, counted by the API itself as the difference in input tokens:
// an empty first turn with and without the server, and a prompt with and without one snapshot
// of the catalog page pasted in. Playwright's extension mode has the same definitions and
// snapshot as Playwright, so it is not asked twice.
import { writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { serve } from './site.mjs';
import { setup, connect, repo } from './tools.mjs';
import { open } from './ops.mjs';
import { claude, MODEL } from './claude.mjs';

const site = await serve();
const ask = 'Reply with OK and nothing else.';
const scratch = mkdtempSync('/tmp/bwc.');
const base = await claude(ask, scratch);
if (base.error) throw new Error(base.error);
console.log('baseline', base.input_tokens);
const rows = [];
for (const tool of ['bwork', 'playwright', 'devtools', 'browser-use']) {
  const s = await setup(tool, site);
  try {
    const first = await claude(ask, s.work, s.server);
    const client = await connect(s.server);
    const ops = await open(tool, client, `${site.url}/`);
    const snapshot = (await ops.snapshot()).replaceAll(site.url, 'http://127.0.0.1:8765');
    await client.close();
    const pasted = await claude(`${ask}\n\n${snapshot}`, scratch);
    rows.push({ tool, tools_offered: first.tools_offered, definitions_tokens: first.input_tokens - base.input_tokens, snapshot_tokens: pasted.input_tokens - base.input_tokens, snapshot_chars: snapshot.length, error: first.error || pasted.error });
    writeFileSync(`${repo}/docs/compare-browser-controllers/snapshot-${tool}.txt`, snapshot + '\n');
    console.log(rows.at(-1));
  } finally { await s.close(); }
}
rmSync(scratch, { recursive: true, force: true });
site.close();
writeFileSync(`${repo}/docs/compare-browser-controllers/tokens.json`, JSON.stringify({ model: MODEL, claude_code: base.claude_code, baseline_input_tokens: base.input_tokens, rows }, null, 1) + '\n');
