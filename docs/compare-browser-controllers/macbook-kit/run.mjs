import { spawn, execFileSync } from 'node:child_process';
import { appendFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { serve, orderCode } from './site.mjs';

const here = path.dirname(new URL(import.meta.url).pathname);
const results = path.join(here, 'results.jsonl');
const [command, arm] = process.argv.slice(2);
const ARMS = ['chrome', 'playwright', 'bwork'];
const MODEL = 'claude-sonnet-5-6';
const SYSTEM = 'You operate a web browser with the tools given. Do exactly what the task asks and no more.';
const SITE = 'http://127.0.0.1:8765';
const TASK = `Open ${SITE}/order and place an order for the name "Ada Lovelace", the email ada@example.com and the plan Pro. Then reply with only the order code shown on the result page.`;
const OK = 'Reply with OK and nothing else.';
const READ = `Open ${SITE}/ and read the page's accessibility tree once, with read_page, browser_snapshot or tab_snapshot, whichever you have. Then reply with only OK.`;

if (command === 'summary') {
  const rows = readFileSync(results, 'utf8').trim().split('\n').map(JSON.parse);
  const median = (a) => [...a].sort((x, y) => x - y)[a.length >> 1];
  for (const kind of ['task', 'definitions', 'snapshot']) for (const name of [...ARMS, 'none']) {
    const some = rows.filter((r) => r.kind === kind && r.arm === name);
    if (!some.length) continue;
    const of = (key) => { const a = some.map((r) => r[key]); return `${median(a)} (${Math.min(...a)} to ${Math.max(...a)})`; };
    if (kind === 'task') console.log(kind, name, `n=${some.length} passed=${some.filter((r) => r.passed).length} seconds=${of('seconds')} turns=${of('turns')} input=${of('input_tokens')} output=${of('output_tokens')}`);
    else console.log(kind, name, `n=${some.length} input=${of('input_tokens')}`);
  }
  process.exit(0);
}
if (!['task', 'definitions', 'snapshot'].includes(command) || !(ARMS.includes(arm) || (command === 'definitions' && arm === 'none'))) {
  console.error('usage: node run.mjs task|definitions|snapshot chrome|playwright|bwork   (definitions also takes none)\n       node run.mjs summary');
  process.exit(2);
}

const work = mkdtempSync(path.join(os.tmpdir(), 'cic.'));

function server(name) {
  if (name === 'playwright') return { command: 'npx', args: ['-y', '@playwright/mcp@0.0.88', '--isolated', '--browser', 'chrome'] };
  if (name === 'bwork') {
    if (!process.env.BWORK || !process.env.BWORK_BRIDGE) throw new Error('set BWORK (the binary) and BWORK_BRIDGE (the socket of the throwaway profile)');
    return { command: process.env.BWORK, args: ['mcp', '--browser', 'real'], env: { BWORK_BRIDGE: process.env.BWORK_BRIDGE } };
  }
  return null;
}

function claude(prompt, name) {
  const mcp = server(name);
  const config = path.join(work, 'mcp.json');
  writeFileSync(config, JSON.stringify({ mcpServers: mcp ? { browser: mcp } : {} }), { mode: 0o600 });
  const env = Object.fromEntries(['PATH', 'HOME', 'USER', 'LOGNAME', 'TMPDIR', 'LANG'].filter((k) => process.env[k]).map((k) => [k, process.env[k]]));
  Object.assign(env, { CLAUDE_CODE_DISABLE_AUTO_MEMORY: '1', DISABLE_AUTOUPDATER: '1' });
  const args = ['-p', prompt, '--model', MODEL, '--system-prompt', SYSTEM, '--mcp-config', config, '--tools', process.env.BUILTIN_TOOLS ?? '', '--setting-sources', '', '--disable-slash-commands', '--no-session-persistence', '--max-turns', '30', '--output-format', 'stream-json', '--verbose'];
  if (process.env.STRICT !== '0') args.push('--strict-mcp-config');
  args.push(name === 'chrome' ? '--chrome' : '--no-chrome');
  const allowed = [name === 'chrome' ? 'mcp__claude-in-chrome' : null, mcp ? 'mcp__browser' : null, process.env.BUILTIN_TOOLS || null].filter(Boolean);
  if (allowed.length) args.push('--allowedTools', allowed.join(','));
  return new Promise((done) => {
    const from = performance.now();
    const child = spawn('claude', args, { env, cwd: work, stdio: ['ignore', 'pipe', 'pipe'] });
    const events = [];
    let buffer = '', stderr = '';
    const timer = setTimeout(() => child.kill(), 600000);
    child.stdout.on('data', (d) => {
      buffer += d;
      for (let at; (at = buffer.indexOf('\n')) >= 0; buffer = buffer.slice(at + 1)) {
        try { events.push({ at: performance.now() - from, ...JSON.parse(buffer.slice(0, at)) }); } catch {}
      }
    });
    child.stderr.on('data', (d) => (stderr += d));
    child.on('close', (code) => {
      clearTimeout(timer);
      const init = events.find((e) => e.type === 'system' && e.subtype === 'init');
      const end = events.find((e) => e.type === 'result');
      const u = end?.usage ?? {};
      const blocks = (type) => events.filter((e) => e.type === type).flatMap((e) => (Array.isArray(e.message.content) ? e.message.content : []).map((c) => ({ at: e.at, ...c })));
      const answers = blocks('user').filter((c) => c.type === 'tool_result');
      const calls = blocks('assistant').filter((c) => c.type === 'tool_use').map((c) => {
        const answer = answers.find((a) => a.tool_use_id === c.id);
        const text = answer ? (typeof answer.content === 'string' ? answer.content : answer.content.filter((p) => p.type === 'text').map((p) => p.text).join('\n')) : '';
        return { name: c.name, input: c.input, ms: answer ? Math.round(answer.at - c.at) : null, error: Boolean(answer?.is_error), text };
      });
      done({
        seconds: Math.round(performance.now() - from) / 1000,
        duration_ms: end?.duration_ms ?? 0,
        duration_api_ms: end?.duration_api_ms ?? 0,
        turns: end?.num_turns ?? 0,
        input_tokens: (u.input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0) + (u.cache_read_input_tokens ?? 0),
        uncached_input_tokens: u.input_tokens ?? 0,
        cache_write_tokens: u.cache_creation_input_tokens ?? 0,
        cache_read_tokens: u.cache_read_input_tokens ?? 0,
        output_tokens: u.output_tokens ?? 0,
        cost_usd_list_price: end?.total_cost_usd ?? 0,
        claude_code: init?.claude_code_version,
        browser_tools_offered: (init?.tools ?? []).filter((t) => t.startsWith('mcp__')).length,
        answer: end?.result ?? '',
        calls,
        error: end ? (end.is_error ? `${end.subtype} ${end.result ?? ''}`.slice(0, 300) : '') : `exit ${code} ${stderr.slice(0, 300)}`,
      });
    });
  });
}

const chromeVersion = () => { try { return execFileSync('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', ['--version']).toString().trim(); } catch { return 'unknown'; } };
const site = command === 'definitions' ? null : await serve(8765);
const stamp = { kind: command, arm, when: new Date().toISOString(), load: Math.round(os.loadavg()[0] * 100) / 100, model: MODEL, machine: `${os.cpus()[0].model} ${os.release()}`, chrome: chromeVersion(), strict_mcp: process.env.STRICT !== '0', builtin_tools: process.env.BUILTIN_TOOLS ?? '' };
let row;
if (command === 'definitions') {
  const r = await claude(OK, arm);
  row = { ...stamp, ...r };
} else if (command === 'task') {
  const r = await claude(TASK, arm);
  const passed = site.orders.length === 1 && site.orders[0].plan === 'Pro' && r.answer.includes(orderCode('Ada Lovelace', 'ada@example.com', 'Pro'));
  row = { ...stamp, ...r, orders: site.orders.length, passed };
  row.calls = row.calls.map(({ text, ...c }) => ({ ...c, result_chars: text.length }));
} else {
  const read = await claude(READ, arm);
  const tree = read.calls.filter((c) => /read_page|snapshot/.test(c.name) && !c.error).at(-1)?.text;
  if (!tree) { console.error('no page tree was read', read.error, read.calls.map((c) => c.name)); site.close(); process.exit(1); }
  mkdirSync(path.join(here, 'snapshots'), { recursive: true });
  writeFileSync(path.join(here, 'snapshots', `${arm}.txt`), tree);
  const base = await claude(OK, 'none');
  const pasted = await claude(`${OK}\n\n${tree}`, 'none');
  row = { ...stamp, input_tokens: pasted.input_tokens - base.input_tokens, snapshot_chars: tree.length, claude_code: pasted.claude_code, error: base.error || pasted.error };
}
site?.close();
if (command !== 'snapshot' && !['none'].includes(arm) && row.browser_tools_offered === 0) console.error('NO BROWSER TOOLS were offered: see "If no tools appear" in README.md. This run is not recorded.');
else {
  appendFileSync(results, JSON.stringify(row) + '\n');
  console.log(command, arm, command === 'task' ? (row.passed ? 'pass' : 'FAIL') : '', `seconds=${row.seconds ?? '-'} turns=${row.turns ?? '-'} input=${row.input_tokens} output=${row.output_tokens ?? '-'} tools=${row.browser_tools_offered ?? '-'} load=${row.load}`, row.error);
}
