// Turns run.mjs's JSON lines into Markdown tables. usage: node bench/linux/report.mjs FILE.jsonl...
import { readFileSync } from 'node:fs';

const rows = process.argv.slice(2).flatMap((f) => readFileSync(f, 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l)));
const median = (xs) => { const s = [...xs].sort((a, b) => a - b), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
const spread = (xs, f) => (xs.length ? `${f(median(xs))} (${f(Math.min(...xs))} to ${f(Math.max(...xs))})` : 'none');
const secs = (ms) => (ms / 1000).toFixed(1);
const mb = (x) => Math.round(x).toString();
const group = (xs, key) => xs.reduce((m, x) => m.set(key(x), [...(m.get(key(x)) ?? []), x]), new Map());

// Under 10% apart is a tie. Lower is better for both measures.
function verdict(a, b) {
  const x = median(a), y = median(b);
  if (Math.abs(x - y) / Math.max(x, y) < 0.1) return `tie (${(x < y ? '-' : '+')}${(Math.abs(x - y) / y * 100).toFixed(0)}%)`;
  const overlap = Math.min(...a) <= Math.max(...b) && Math.min(...b) <= Math.max(...a);
  return `${x < y ? `bwork wins, ${(y / x).toFixed(2)}x` : `bwork loses, ${(x / y).toFixed(2)}x`}${overlap ? ', ranges overlap' : ''}`;
}

const out = [], detail = [];
out.push('| suite | browser | workers | video | tool | runs | wall s, median (range) | wall s, runs with no failure only | peak memory MB (PSS), median (range) | runs with a failure | failed / executed | flaky tests | always failing |');
out.push('|---|---|---|---|---|---|---|---|---|---|---|---|---|');
const verdicts = ['| suite | browser | workers | video | against | wall time | peak memory |', '|---|---|---|---|---|---|---|'];
for (const [cell, all] of [...group(rows, (r) => [r.suite, r.browser, r.jobs, r.video].join('|'))].sort()) {
  const tools = group(all, (r) => r.tool);
  for (const [tool, runs] of [...tools].sort()) {
    const seen = new Map();
    let executed = 0, failed = 0, bad = 0;
    const clean = [];
    // A test missing from a run (the run died) counts as failed.
    const names = new Set(runs.flatMap((r) => Object.keys(r.tests)));
    for (const r of runs) {
      let here = 0;
      for (const t of names) {
        const ok = r.tests[t] === true;
        executed++;
        if (!ok) { failed++; here++; }
        seen.set(t, [...(seen.get(t) ?? []), ok]);
      }
      if (here || r.exit !== 0) bad++;
      else clean.push(r.wall_ms);
    }
    const flaky = [...seen].filter(([, v]) => v.includes(true) && v.includes(false));
    const broken = [...seen].filter(([, v]) => !v.includes(true));
    out.push(`| ${cell.replaceAll('|', ' | ')} | ${tool} | ${runs.length} | ${spread(runs.map((r) => r.wall_ms), secs)} | ${clean.length ? `${spread(clean, secs)}, n=${clean.length}` : 'none'} | ${spread(runs.map((r) => r.peak_pss_mb), mb)} | ${bad}/${runs.length} | ${failed}/${executed} (${(100 * failed / executed).toFixed(2)}%) | ${flaky.length} of ${names.size} | ${broken.length} |`);
    for (const [t, v] of [...flaky, ...broken]) {
      const why = runs.map((r) => r.errors[t]).find(Boolean) ?? '';
      detail.push(`| ${cell.replaceAll('|', ' | ')} | ${tool} | ${t.replaceAll('|', '\\|')} | ${v.filter((ok) => !ok).length}/${v.length} | ${why.replace(/\s+/g, ' ').replaceAll('|', '\\|').slice(0, 160)} |`);
    }
  }
  const bw = tools.get('bwork');
  for (const [tool, runs] of [...tools].sort()) {
    if (tool === 'bwork' || !bw) continue;
    verdicts.push(`| ${cell.replaceAll('|', ' | ')} | ${tool} | ${verdict(bw.map((r) => r.wall_ms), runs.map((r) => r.wall_ms))} | ${verdict(bw.map((r) => r.peak_pss_mb), runs.map((r) => r.peak_pss_mb))} |`);
  }
}
const film = ['| suite | browser | workers | tool | videos per run | seconds of footage per run, median | first file: codec, size, fps, seconds |', '|---|---|---|---|---|---|---|'];
for (const [cell, runs] of [...group(rows.filter((r) => r.video === 'on'), (r) => [r.suite, r.browser, r.jobs, r.tool].join(' | '))].sort()) {
  film.push(`| ${cell} | ${median(runs.map((r) => r.videos))} | ${median(runs.map((r) => r.video_s))} | ${runs[0].video_sample} |`);
}
console.log(`## Video produced\n\n${film.join('\n')}\n`);
console.log(`## Results\n\n${out.join('\n')}\n\n## Wins and losses (under 10% is a tie)\n\n${verdicts.join('\n')}\n\n## Tests that failed\n\n| suite | browser | workers | video | tool | test | failed | first error |\n|---|---|---|---|---|---|---|---|\n${detail.join('\n')}`);
