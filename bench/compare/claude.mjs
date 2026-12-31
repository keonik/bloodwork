import { spawn } from 'node:child_process';
import { writeFileSync } from 'node:fs';

export const MODEL = 'claude-sonnet-5-6';
export const SYSTEM = 'You operate a web browser with the tools given. Do exactly what the task asks and no more.';

export function claude(prompt, work, server) {
  const config = `${work}/mcp.json`;
  writeFileSync(config, JSON.stringify({ mcpServers: server ? { browser: { command: server.command, args: server.args, env: server.env } } : {} }), { mode: 0o600 });
  const env = Object.fromEntries(['PATH', 'HOME', 'USER', 'LOGNAME', 'TMPDIR', 'LANG'].filter((k) => process.env[k]).map((k) => [k, process.env[k]]));
  Object.assign(env, { CLAUDE_CODE_DISABLE_AUTO_MEMORY: '1', DISABLE_AUTOUPDATER: '1' });
  const args = ['-p', prompt, '--model', MODEL, '--system-prompt', SYSTEM, '--mcp-config', config, '--strict-mcp-config', '--tools', '', '--setting-sources', '', '--disable-slash-commands', '--no-session-persistence', '--max-turns', '30', '--output-format', 'stream-json', '--verbose'];
  if (server) args.push('--allowedTools', 'mcp__browser');
  return new Promise((ok) => {
    const from = performance.now();
    const child = spawn('claude', args, { env, cwd: work, stdio: ['ignore', 'pipe', 'pipe'] });
    let stdout = '', stderr = '';
    const timer = setTimeout(() => child.kill(), 240000);
    child.stdout.on('data', (d) => (stdout += d));
    child.stderr.on('data', (d) => (stderr += d));
    child.on('close', (code) => {
      clearTimeout(timer);
      const events = stdout.split('\n').flatMap((l) => { try { return [JSON.parse(l)]; } catch { return []; } });
      const init = events.find((e) => e.type === 'system' && e.subtype === 'init');
      const done = events.find((e) => e.type === 'result');
      const u = done?.usage ?? {};
      const calls = events.filter((e) => e.type === 'assistant').flatMap((e) => e.message.content).filter((c) => c.type === 'tool_use').map((c) => ({ name: c.name.replace('mcp__browser__', ''), input: c.input }));
      ok({
        seconds: Math.round(performance.now() - from) / 1000,
        api_seconds: (done?.duration_api_ms ?? 0) / 1000,
        claude_code: init?.claude_code_version,
        tools_offered: init?.tools?.length,
        turns: done?.num_turns ?? 0,
        calls,
        input_tokens: (u.input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0) + (u.cache_read_input_tokens ?? 0),
        output_tokens: u.output_tokens ?? 0,
        uncached_input_tokens: u.input_tokens ?? 0,
        cache_write_tokens: u.cache_creation_input_tokens ?? 0,
        cache_read_tokens: u.cache_read_input_tokens ?? 0,
        cost_usd_list_price: done?.total_cost_usd ?? 0,
        answer: done?.result ?? '',
        error: done ? (done.is_error ? `${done.subtype} ${done.result ?? ''}`.slice(0, 300) : '') : `exit ${code} ${stderr.slice(0, 300)}`,
      });
    });
  });
}
