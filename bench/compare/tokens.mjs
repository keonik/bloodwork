import { writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { serve } from './site.mjs';
import { setup, connect, repo } from './tools.mjs';
import { open } from './ops.mjs';
import { claude, MODEL } from './claude.mjs';

const site = await serve();
const ask = 'Reply with OK and nothing else.';
const scratch = mkdtempSync('/tmp/bwc.');
const median = (a) => [...a].sort((x, y) => x - y)[a.length >> 1];
const TOOLS = ['bwork', 'playwright', 'devtools', 'browser-use'];
const rounds = [];
const out = `${repo}/docs/compare-browser-controllers`;
for (let round = 0; round < 5; round++) {
  const base = await claude(ask, scratch);
  if (base.error) throw new Error(base.error);
  const row = { round, claude_code: base.claude_code, baseline_input_tokens: base.input_tokens, tools: {} };
  for (const tool of TOOLS) {
    const s = await setup(tool, site);
    try {
      const first = await claude(ask, s.work, s.server);
      const client = await connect(s.server);
      const ops = await open(tool, client, `${site.url}/`);
      const snapshot = (await ops.snapshot()).replaceAll(site.url, 'http://127.0.0.1:8765');
      await client.close();
      const pasted = await claude(`${ask}\n\n${snapshot}`, scratch);
      row.tools[tool] = { tools_offered: first.tools_offered, definitions_tokens: first.input_tokens - base.input_tokens, snapshot_tokens: pasted.input_tokens - base.input_tokens, snapshot_chars: snapshot.length, error: first.error || pasted.error };
      if (round === 0) writeFileSync(`${out}/snapshot-${tool}.txt`, snapshot + '\n');
      console.log(round, tool, row.tools[tool]);
    } finally { await s.close(); }
  }
  rounds.push(row);
  const summary = TOOLS.filter((t) => rounds.every((r) => r.tools[t])).map((tool) => {
    const all = (key) => rounds.map((r) => r.tools[tool][key]);
    return { tool, tools_offered: all('tools_offered')[0], definitions_tokens: median(all('definitions_tokens')), snapshot_tokens: median(all('snapshot_tokens')), snapshot_chars: median(all('snapshot_chars')), errors: all('error').filter(Boolean).length };
  });
  writeFileSync(`${out}/tokens.json`, JSON.stringify({ model: MODEL, claude_code: base.claude_code, summary, rounds }, null, 1) + '\n');
}
rmSync(scratch, { recursive: true, force: true });
site.close();
