// Sums up eval/traces: one line per model, then its failures and failed tool calls.
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
const root = path.join(path.dirname(new URL(import.meta.url).pathname), 'traces');
for (const dir of readdirSync(root).sort()) {
  const runs = readdirSync(path.join(root, dir)).map((f) => {
    const [head, ...calls] = readFileSync(path.join(root, dir, f), 'utf8').trim().split('\n').map((l) => JSON.parse(l));
    return { ...head, calls, bad: calls.filter((c) => !c.ok) };
  });
  const both = (k) => {
    const xs = runs.map((r) => r[k]).sort((a, b) => a - b);
    return `${(xs.reduce((a, b) => a + b, 0) / xs.length).toFixed(1)} (${xs[xs.length >> 1]})`;
  };
  console.log(`${dir}: ${runs.filter((r) => r.success).length}/${runs.length}  calls ${both('steps')}  input ${both('input_tokens')}  output ${both('output_tokens')}  seconds ${both('seconds')}  failed calls ${runs.reduce((n, r) => n + r.bad.length, 0)}/${runs.reduce((n, r) => n + r.calls.length, 0)}`);
  for (const r of runs.filter((r) => !r.success)) console.log(`  FAIL ${r.task}: ${JSON.stringify(r.answer.slice(0, 300))} ${r.error}`);
  for (const r of runs) for (const c of r.bad) console.log(`  bad call in ${r.task}: ${c.tool ?? c.verb} ${JSON.stringify(c.input ?? c.args)} -> ${c.error}`);
}
