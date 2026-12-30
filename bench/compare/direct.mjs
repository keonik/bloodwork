// Time of one tool call, without a model: 5 rounds, each a fresh browser and MCP server, 10 calls
// of each operation. Tools are interleaved by round. The first call of each is thrown away.
import { writeFileSync } from 'node:fs';
import { serve } from './site.mjs';
import { TOOLS, setup, connect, repo } from './tools.mjs';
import { open } from './ops.mjs';
import { quiet } from './quiet.mjs';

const site = await serve();
const rounds = [];
for (let round = 0; round < 5; round++) {
  for (let i = 0; i < TOOLS.length; i++) {
    const tool = TOOLS[(i + round) % TOOLS.length];
    const load = await quiet();
    const s = await setup(tool, site);
    try {
      const client = await connect(s.server);
      const ops = await open(tool, client, `${site.url}/`);
      const row = { tool, round, load, browser: s.browser.version, ms: {}, chars: {} };
      for (const op of ['read', 'snapshot', 'click']) {
        await ops[op]();
        row.ms[op] = [];
        for (let n = 0; n < 10; n++) {
          const from = performance.now();
          const text = await ops[op]();
          row.ms[op].push(Math.round((performance.now() - from) * 100) / 100);
          row.chars[op] = text.length;
        }
      }
      // Every click has to have arrived, or the click times mean nothing.
      const seen = await ops.read();
      row.clicks_seen = Number(seen.match(/Count (\d+)/)?.[1]);
      rounds.push(row);
      console.log(new Date().toISOString(), round, tool, load, Object.fromEntries(Object.entries(row.ms).map(([k, v]) => [k, [...v].sort((a, b) => a - b)[5]])), 'clicks', row.clicks_seen);
      await client.close();
    } finally { await s.close(); }
  }
}
site.close();
writeFileSync(`${repo}/docs/compare-browser-controllers/direct.json`, JSON.stringify({ when: new Date().toISOString(), rounds }) + '\n');
