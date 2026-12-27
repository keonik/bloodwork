// Runs the tasks with an agent and scores them.
//   node eval/run.mjs claude haiku|sonnet|... [--only id,id]
//   node eval/run.mjs claude-full haiku        (the ordinary `bwork mcp` surface, to compare)
//   BLOOD_LITE_BASE_URL=... BLOOD_LITE_API_KEY=... node eval/run.mjs lite MODEL [--only id,id]
// SIGTERM stops it cleanly; the task it was on leaves nothing behind, so --only can redo it.
// Writes eval/traces/<model>/<task>.jsonl (a summary line, then one line per tool call).
import { spawn } from 'node:child_process';
import http from 'node:http';
import https from 'node:https';
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, existsSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { shop } from './shop.mjs';
import { tasks } from './tasks.mjs';

const [runner, model] = process.argv.slice(2);
const only = process.argv.includes('--only') ? process.argv[process.argv.indexOf('--only') + 1].split(',') : null;
const repo = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const bwork = path.join(repo, 'build/bwork');
const browser = process.env.BWORK_EVAL_BROWSER ?? 'headless-shell';
const lite = process.env.BLOOD_LITE ?? path.join(os.homedir(), 'Development/blood-lite/blood-lite');
const full = runner === 'claude-full';
const out = path.join(repo, 'eval/traces', model.replaceAll('/', '_') + (full ? '-full' : ''));
mkdirSync(out, { recursive: true });
const TIMEOUT = 180_000;
const MAX_TURNS = 20;
const system = 'You operate a web browser with the tools given. Start with goto /. Every action returns the page as it is afterwards; elements have refs like e3. Do exactly what the task asks and no more. When done, reply with the answer or a one-line confirmation.';
const names = full ? ['browser_goto', 'browser_snapshot', 'browser_click', 'browser_fill', 'browser_type', 'browser_press', 'browser_select', 'browser_wait'] : ['look', 'goto', 'click', 'fill', 'select', 'press'];
const fullSystem = 'You operate a web browser with the tools given. Start with browser_goto /. browser_snapshot shows the page; elements have refs, used as the selector ref=N. Do exactly what the task asks and no more. When done, reply with the answer or a one-line confirmation.';
// Stopped from outside: take the children down too and leave no trace for the unfinished task.
const children = new Set();
let current = null;
for (const signal of ['SIGTERM', 'SIGINT']) {
  process.on(signal, () => {
    for (const child of children) child.kill();
    if (current) rmSync(current, { recursive: true, force: true });
    process.exit(75);
  });
}
const track = (child) => { children.add(child); child.on('close', () => children.delete(child)); return child; };
const sleep = (ms) => new Promise((ok) => setTimeout(ok, ms));

function run(cmd, args, env, cwd) {
  return new Promise((ok) => {
    const child = track(spawn(cmd, args, { env, cwd, stdio: ['ignore', 'pipe', 'pipe'] }));
    let stdout = '', stderr = '';
    const timer = setTimeout(() => child.kill(), TIMEOUT);
    child.stdout.on('data', (d) => (stdout += d));
    child.stderr.on('data', (d) => (stderr += d));
    child.on('close', (code) => { clearTimeout(timer); ok({ code, stdout, stderr }); });
  });
}
// Blood Lite's event stream carries no token counts, so a pass-through on loopback reads them
// off the model server's replies. It forwards headers as they are and keeps none of them.
async function meter(upstream) {
  const use = { requests: 0, input: 0, output: 0 };
  const target = new URL(upstream);
  const server = http.createServer((req, res) => {
    const out = (target.protocol === 'https:' ? https : http).request(target.origin + req.url, { method: req.method, headers: { ...req.headers, host: target.host, 'accept-encoding': 'identity' } }, (back) => {
      let text = '';
      res.writeHead(back.statusCode, back.headers);
      back.on('data', (d) => { text += d; res.write(d); });
      back.on('end', () => {
        res.end();
        if (!req.url.endsWith('/chat/completions')) return;
        use.requests += 1;
        for (const line of text.split('\n')) {
          try {
            const u = JSON.parse(line.replace(/^data: /, '')).usage;
            if (u) { use.input += u.prompt_tokens ?? 0; use.output += u.completion_tokens ?? 0; }
          } catch {}
        }
      });
    });
    out.on('error', () => { res.writeHead(502); res.end(); });
    req.pipe(out);
  });
  await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
  return { use, url: `http://127.0.0.1:${server.address().port}${target.pathname}`, close: () => { server.closeAllConnections(); server.close(); } };
}
const events = (text) => text.split('\n').flatMap((l) => { try { return [JSON.parse(l)]; } catch { return []; } });

async function claude(prompt, base, trace, work) {
  const config = path.join(work, 'mcp.json');
  writeFileSync(config, JSON.stringify({ mcpServers: { bwork: { command: bwork, args: ['mcp', ...(full ? [] : ['--small']), '--browser', browser, '--base', base, '--trace', trace] } } }));
  const r = await run('claude', ['-p', prompt, '--model', model, '--system-prompt', full ? fullSystem : system, '--mcp-config', config, '--strict-mcp-config', '--tools', '', '--allowedTools', names.map((n) => `mcp__bwork__${n}`).join(','), '--setting-sources', '', '--no-session-persistence', '--output-format', 'stream-json', '--verbose'], process.env, work);
  const done = events(r.stdout).find((e) => e.type === 'result');
  const u = done?.usage ?? {};
  return { answer: done?.result ?? '', turns: done?.num_turns ?? 0, input: (u.input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0) + (u.cache_read_input_tokens ?? 0), output: u.output_tokens ?? 0, error: done ? (done.is_error ? done.subtype : '') : `exit ${r.code} ${r.stderr.slice(0, 300)}` };
}

async function bloodLite(prompt, base, trace, work) {
  // A home of its own, so the person's Blood Lite settings are neither read nor changed.
  const home = path.join(work, 'home');
  const ext = path.join(home, '.blood-lite/extensions/bwork');
  mkdirSync(ext, { recursive: true });
  const manifest = await run(bwork, ['agent', 'manifest', bwork], process.env, work);
  writeFileSync(path.join(ext, 'extension.json'), manifest.stdout);
  const guard = path.join(home, '.blood-lite/extensions/guard');
  mkdirSync(guard, { recursive: true });
  writeFileSync(path.join(guard, 'extension.json'), JSON.stringify({ command: [process.execPath, path.join(repo, 'eval/guard.mjs')], events: ['tool_call'] }));
  const env = { ...process.env, HOME: home, BWORK_AGENT: path.join(work, 'agent.sock'), BWORK_BROWSERS: process.env.BWORK_BROWSERS ?? path.join(os.homedir(), '.cache/bwork/browsers') };
  const { BLOOD_LITE_API_KEY, ...quiet } = env;
  const agent = track(spawn(bwork, ['agent', '--browser', browser, '--base', base, '--trace', trace], { env: quiet, stdio: 'ignore' }));
  while (!existsSync(env.BWORK_AGENT)) await sleep(20);
  const proxy = await meter(process.env.BLOOD_LITE_BASE_URL);
  const r = await run(lite, ['-p', `${system}\n\nTask: ${prompt}`, '--model', model, '--mode', 'json', '--max-turns', String(MAX_TURNS), '--no-context-files', '--skills', 'off', '--permissions', 'auto'], { ...env, BLOOD_LITE_BASE_URL: proxy.url }, work);
  proxy.close();
  await run(bwork, ['do', 'stop'], quiet, work);
  await new Promise((ok) => (agent.exitCode !== null ? ok() : agent.on('close', ok)));
  const messages = events(r.stdout).filter((e) => e.type === 'message_end' && e.message?.role === 'assistant').map((e) => e.message);
  const text = (m) => (typeof m?.content === 'string' ? m.content : (m?.content ?? []).filter((c) => c.type === 'text').map((c) => c.text).join(''));
  return { answer: text(messages.at(-1)), turns: proxy.use.requests, input: proxy.use.input, output: proxy.use.output, error: r.code === 0 ? '' : `exit ${r.code} ${r.stderr.split('\n').slice(-3).join(' ').slice(0, 300)}` };
}

const rows = [];
for (const [id, prompt, score] of tasks) {
  if (only && !only.includes(id)) continue;
  while (os.loadavg()[1] >= 6) await sleep(20_000);
  const server = shop();
  await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
  const base = `http://127.0.0.1:${server.address().port}`;
  const work = mkdtempSync('/tmp/bwork-eval.');
  current = work;
  const trace = path.join(work, 'trace.jsonl');
  const start = performance.now();
  const r = await (runner.startsWith('claude') ? claude : bloodLite)(prompt, base, trace, work);
  const seconds = Math.round((performance.now() - start) / 100) / 10;
  const state = await (await fetch(`${base}/_state`)).json();
  server.closeAllConnections();
  server.close();
  const steps = existsSync(trace) ? events(readFileSync(trace, 'utf8')) : [];
  const success = score(state, r.answer);
  const row = { task: id, model, runner, success, steps: steps.length, turns: r.turns, input_tokens: r.input, output_tokens: r.output, seconds, error: r.error };
  rows.push(row);
  writeFileSync(path.join(out, `${id}.jsonl`), [{ ...row, system: full ? fullSystem : system, prompt, answer: r.answer }, ...steps].map((x) => JSON.stringify(x)).join('\n').replaceAll(base, '').replaceAll(process.env.BLOOD_LITE_API_KEY || '\0', '[key]') + '\n');
  rmSync(work, { recursive: true, force: true });
  console.log(`${success ? 'pass' : 'FAIL'} ${id.padEnd(18)} steps ${String(row.steps).padStart(2)}  tokens ${row.input_tokens}+${row.output_tokens}  ${seconds}s ${r.error}`);
}
const n = rows.length;
const mean = (k) => Math.round((rows.reduce((s, r) => s + r[k], 0) / n) * 10) / 10;
console.log(JSON.stringify({ model, tasks: n, passed: rows.filter((r) => r.success).length, steps: mean('steps'), input_tokens: Math.round(mean('input_tokens')), output_tokens: Math.round(mean('output_tokens')), seconds: mean('seconds') }));
