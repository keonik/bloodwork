// One small task from start to end: fill the order form, submit it, read the code. Same model and
// prompt for every tool; a fresh session, browser and server per run. 5 runs each, interleaved.
//   node bench/compare/agent.mjs [--smoke tool]
import { writeFileSync } from 'node:fs';
import { serve, orderCode } from './site.mjs';
import { TOOLS, setup, repo } from './tools.mjs';
import { claude, MODEL, SYSTEM } from './claude.mjs';
import { quiet } from './quiet.mjs';

const smoke = process.argv[2] === '--smoke' ? process.argv[3] : null;
const site = await serve();
const prompt = () => `Open ${site.url}/order and place an order for the name "Ada Lovelace", the email ada@example.com and the plan Pro. Then reply with only the order code shown on the result page.`;
const expected = orderCode('Ada Lovelace', 'ada@example.com', 'Pro');
const out = `${repo}/docs/compare-browser-controllers/agent.json`;
const runs = [];
for (let run = 0; run < (smoke ? 1 : 5); run++) {
  for (let i = 0; i < (smoke ? 1 : TOOLS.length); i++) {
    const tool = smoke ?? TOOLS[(i + run) % TOOLS.length];
    const load = smoke ? 0 : await quiet();
    const s = await setup(tool, site);
    try {
      const before = site.orders.length;
      const r = await claude(prompt(), s.work, s.server);
      const orders = site.orders.slice(before);
      const passed = orders.length === 1 && orders[0].plan === 'Pro' && r.answer.includes(expected);
      runs.push({ tool, run, load, passed, ...r });
      console.log(new Date().toISOString(), run, tool, passed ? 'pass' : 'FAIL', `${r.seconds}s api ${r.api_seconds}s calls ${r.calls.length} in ${r.input_tokens} out ${r.output_tokens} offered ${r.tools_offered} load ${load}`, r.error);
      if (smoke) console.log(r.answer, r.calls.map((c) => c.name).join(' '));
    } finally { await s.close(); }
    // Written as it goes, so that a stopped batch loses nothing that was paid for.
    if (!smoke) writeFileSync(out, JSON.stringify({ model: MODEL, system: SYSTEM, prompt: prompt().replace(site.url, '<site>'), runs }, null, 1).replaceAll(site.url, '<site>') + '\n');
  }
}
site.close();
