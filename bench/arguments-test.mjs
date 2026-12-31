import { spawnSync, execFile } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { buildId, stamped } from './build-id.mjs';

const bwork = process.env.BWORK ?? path.join(process.cwd(), 'build/bwork');
const work = mkdtempSync('/tmp/bwork-arguments.');
const env = { ...process.env, HOME: work, BWORK_BRIDGE: path.join(work, 'bridge.sock'), BWORK_AGENT: path.join(work, 'agent.sock') };
let failures = 0;
const check = (ok, what, detail = '') => { if (!ok) failures++; console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}${ok ? '' : '  ' + String(detail).replace(/\s+/g, ' ').slice(0, 400)}`); };

const reached = [];
const listen = (at, answer) => new Promise((ok) => {
  const server = net.createServer((c) => {
    let said = '';
    c.on('data', (d) => {
      said += d;
      const lines = said.split('\n');
      said = lines.pop();
      for (const line of lines) c.write(`${JSON.stringify(answer(JSON.parse(line)))}\n`);
    });
    c.on('error', () => {});
  });
  server.listen(at, () => ok(server));
});
const host = await listen(env.BWORK_BRIDGE, ({ id, tool, args }) => {
  if (tool === 'bwork_protocol') return { id, protocol: 1 };
  reached.push({ tool, args });
  return { id, result: tool === 'tab_open' ? 'tab 7: <http://a.example/>' : tool === 'tab_look' ? 'url: http://a.example/\ntitle: "a"\npage' : 'done' };
});
const agent = await listen(env.BWORK_AGENT, ({ tool, input }) => { reached.push({ tool, input }); return { content: 'done' }; });

const run = (args, input) => new Promise((ok) => {
  const child = execFile(bwork, args, { env, timeout: 20000 }, (e, out, err) => ok({ code: e ? e.code : 0, text: out + err }));
  child.stdin.end(input ?? '');
});
const mcp = async (flags, calls) => {
  const lines = [{ id: 0, method: 'initialize', params: { protocolVersion: '2025-06-18' } }, { id: 1, method: 'tools/list' }, ...calls.map((params, i) => ({ id: i + 2, method: 'tools/call', params }))];
  const { text } = await run(['mcp', ...flags], lines.map((l) => `${JSON.stringify({ jsonrpc: '2.0', ...l })}\n`).join(''));
  const replies = Object.fromEntries(text.trim().split('\n').map((l) => JSON.parse(l)).map((r) => [r.id, r.result]));
  return { tools: replies[1].tools, said: calls.map((_, i) => ({ ok: !replies[i + 2].isError, text: replies[i + 2].content[0].text })) };
};
const wrong = (properties) => ({ ...Object.fromEntries(Object.keys(properties).map((k) => [k, '1'])), bogus: '1' });

try {
  const slip = await run(['bridge', 'tab_read', 'target=690226291']);
  check(slip.code === 2 && slip.text.includes('tab_read does not take "target"; it takes tab. Nothing was done'), 'command line: a wrong name is refused by name, with the right ones', slip.text);
  const bare = await run(['bridge', 'tab_read']);
  check(bare.code === 2 && bare.text.includes('needs tab') && bare.text.includes('never means the tab in front'), 'command line: a call without a tab says the tab in front is not meant', bare.text);

  for (const [what, flags] of [['real browser', ['--browser', 'real']], ['real browser, small', ['--browser', 'real', '--small']], ['headless engine', ['--browser', 'headless']]]) {
    const { tools } = await mcp(flags, []);
    const { said } = await mcp(flags, tools.map((t) => ({ name: t.name, arguments: wrong(t.inputSchema.properties) })));
    const missed = tools.filter((t, i) => said[i].ok || !said[i].text.includes(`${t.name} does not take "bogus"; it takes ${Object.keys(t.inputSchema.properties).join(', ') || 'no arguments'}`));
    check(tools.length > 5 && !missed.length, `mcp, ${what}: all ${tools.length} tools refuse a name they do not take`, JSON.stringify(missed.map((t) => t.name)) + JSON.stringify(said));
    if (what !== 'real browser') continue;
    const cli = await Promise.all(tools.map((t) => run(['bridge', t.name, ...Object.entries(wrong(t.inputSchema.properties)).map(([k, v]) => `${k}=${v}`)])));
    check(cli.every((r, i) => r.code === 2 && r.text.includes(`${tools[i].name} does not take "bogus"`)), 'command line: so do all of them', JSON.stringify(cli));
  }

  const good = { do: 'click', target: '#a' };
  const steps = await mcp(['--browser', 'real'], [
    { name: 'tab_steps', arguments: { tab: 7, steps: [good, { do: 'type', target: '#a', value: 'x' }] } },
    { name: 'tab_steps', arguments: { tab: 7, steps: JSON.stringify([{ do: 'click', selector: '#a' }]) } },
    { name: 'tab_steps', arguments: { tab: 7, steps: [{ ...good, tab: 8 }] } },
  ]);
  check(steps.said[0].text.includes('step 2: type does not take "value"') && steps.said[1].text.includes('step 1: click does not take "selector"') && steps.said[2].text.includes("all steps run in the call's tab"), 'mcp: a step is refused by its number before any step runs', JSON.stringify(steps.said));

  for (const [args, part] of [[['do', 'fill', 'e3', 'two', 'words'], 'fill takes ref text, not 3 words'], [['do', 'look', 'e3'], 'look takes no arguments']]) {
    const r = await run(args);
    check(r.code === 2 && r.text.includes(part), `${args.join(' ')} is refused instead of dropping a word`, r.text);
  }
  check(!reached.length, 'and none of these reached a browser', JSON.stringify(reached));

  const extra = await mcp(['--browser', 'real'], [
    { name: 'tab_read', arguments: { tab: 7 }, _meta: { progressToken: 3 }, task: { ttl: 5 }, unheard: true },
    { name: 'tab_read', arguments: { tab: 7, _meta: { progressToken: 3 } } },
    { name: 'tabs_list' },
    { name: 'tabs_list', arguments: null },
    { name: 'tab_type', arguments: { tab: 7, target: '#a', text: '' } },
    { name: 'tab_steps', arguments: { tab: 7, steps: [good, { ...good, tab: '7' }] } },
  ]);
  check(extra.said.every((r) => r.ok) && reached.length === 6, "mcp: a client's extra fields, left-out arguments and empty text are no obstacle", JSON.stringify(extra.said));
  reached.length = 0;
  const small = await mcp(['--browser', 'real', '--small'], [{ name: 'goto', arguments: { url: 'http://a.example/' }, _meta: {} }, { name: 'fill', arguments: { ref: 'e3', text: 'x', _meta: {} } }]);
  check(small.said.every((r) => r.ok) && reached.some((r) => r.tool === 'tab_type' && r.args.own === true), 'mcp, small: the same, and it still marks its calls as its own', JSON.stringify([small.said, reached]));
  check((await run(['do', 'fill', 'e3', 'two words'])).text.trim() === 'done', 'do: quoted text goes through');

  const help = await run(['help']);
  const [long, short, removal] = [await run(['mcp', '--help']), await run(['mcp', '-h']), await run(['uninstall', '--help'])];
  check(help.text.includes('MCP server on stdio') && [long, short, removal].every((r) => r.code === 0 && r.text === help.text), 'mcp --help, -h and --help after any command show the help and do nothing else', long.text);

  const said = spawnSync(bwork, ['--version'], { encoding: 'utf8' }).stdout;
  const version = JSON.parse(readFileSync('extension/manifest.json', 'utf8')).version;
  check(said === `bwork ${version}\nextension build ${buildId()}\n` && stamped() === buildId(), '--version: the version alone on the first line, then the build id the popup shows', `${said} ${stamped()} ${buildId()}`);
} finally {
  host.close();
  agent.close();
  rmSync(work, { recursive: true, force: true });
}
console.log(failures ? `${failures} FAILED` : 'all passed');
process.exit(failures ? 1 : 0);
