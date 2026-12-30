// Prints each tool's definitions (names and parameters) and records their size. No model.
import { writeFileSync, mkdirSync } from 'node:fs';
import { serve } from './site.mjs';
import { TOOLS, setup, connect, repo } from './tools.mjs';

const out = `${repo}/docs/compare-browser-controllers`;
mkdirSync(out, { recursive: true });
const site = await serve();
const summary = {};
for (const tool of process.argv[2] ? process.argv[2].split(',') : TOOLS) {
  const s = await setup(tool, site);
  try {
    const client = await connect(s.server);
    const tools = await client.list();
    summary[tool] = { server: client.init.serverInfo, browser: s.browser.version, count: tools.length, tools_json_bytes: JSON.stringify(tools).length, instructions_bytes: (client.init.instructions ?? '').length, names: tools.map((t) => t.name) };
    console.log(tool, summary[tool].count, summary[tool].tools_json_bytes, summary[tool].instructions_bytes);
    console.log(tools.filter((t) => /click|snapshot|navigate|new_page|evaluate|tabs|^tab_/.test(t.name)).map((t) => `  ${t.name}(${Object.keys(t.inputSchema.properties ?? {}).join(', ')}) required ${t.inputSchema.required ?? []}`).join('\n'));
    await client.close();
  } finally { await s.close(); }
}
site.close();
if (!process.argv[2]) writeFileSync(`${out}/tool-definitions.json`, JSON.stringify(summary, null, 1) + '\n');
