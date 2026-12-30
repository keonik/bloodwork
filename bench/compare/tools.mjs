// One throwaway browser and one MCP server per tool, plus a small MCP client. Every tool drives the
// same Chromium binary, headless, on a profile that is made here and removed afterwards. HOME is
// pointed into the scratch directory for every server, so none can find a real browser profile.
import { spawn, execFileSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, readFileSync, existsSync, rmSync, writeFileSync, chmodSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export const repo = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../..');
const deps = process.env.BWCMP_DIR ?? '/tmp/bwcmp';
export const chrome = readFileSync(path.join(process.env.BWORK_BROWSERS ?? path.join(os.homedir(), '.cache/bwork/browsers'), 'chromium.path'), 'utf8').trim();
const bwork = path.join(repo, 'build/bwork');
const BWORK_EXT = 'jajjpklmcabeffnboiefoloohcfflmbp';
const PW_EXT = 'mmlmfjhmonkocbjadbfplnigmagldckm';
const sleep = (ms) => new Promise((ok) => setTimeout(ok, ms));

export const TOOLS = ['bwork', 'playwright', 'playwright-ext', 'devtools', 'browser-use'];

async function browser(work, env, extension) {
  const profile = path.join(work, 'profile');
  mkdirSync(profile, { recursive: true });
  const flags = ['--headless=new', `--user-data-dir=${profile}`, '--remote-debugging-port=0', '--no-first-run', '--no-default-browser-check', '--use-mock-keychain', '--password-store=basic', '--window-size=1280,900'];
  if (extension) flags.push(`--load-extension=${extension}`, `--disable-extensions-except=${extension}`);
  const child = spawn(chrome, [...flags, 'about:blank'], { env, stdio: 'ignore' });
  const portFile = path.join(profile, 'DevToolsActivePort');
  while (!existsSync(portFile) || readFileSync(portFile, 'utf8').split('\n').length < 2) await sleep(20);
  const [port, ws] = readFileSync(portFile, 'utf8').split('\n');
  const socket = new WebSocket(`ws://127.0.0.1:${port}${ws}`);
  await new Promise((ok) => socket.addEventListener('open', ok));
  let next = 0;
  const waiting = new Map();
  socket.addEventListener('message', (m) => { const d = JSON.parse(m.data); waiting.get(d.id)?.(d); });
  const cdp = (method, params = {}, sessionId) => new Promise((ok) => { waiting.set(++next, ok); socket.send(JSON.stringify({ id: next, method, params, sessionId })); });
  const version = (await cdp('Browser.getVersion')).result.product;
  const openPage = async (url) => {
    const { targetId } = (await cdp('Target.createTarget', { url })).result;
    const { sessionId } = (await cdp('Target.attachToTarget', { targetId, flatten: true })).result;
    await sleep(500);
    const run = async (expression) => (await cdp('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true }, sessionId)).result.result.value;
    return { run, close: () => cdp('Target.closeTarget', { targetId }) };
  };
  const close = async () => {
    const gone = new Promise((ok) => (child.exitCode !== null ? ok() : child.once('exit', ok)));
    child.kill('SIGKILL');
    await gone;
  };
  return { profile, port, cdp, openPage, version, close };
}

/** Starts the browser for `tool` and says how to start its MCP server. */
export async function setup(tool, site) {
  const work = mkdtempSync('/tmp/bwc.');
  const home = path.join(work, 'home');
  mkdirSync(home);
  const env = { PATH: process.env.PATH, TMPDIR: process.env.TMPDIR ?? '/tmp', HOME: home };
  let b, server;
  const cleanups = [];
  if (tool === 'bwork') {
    env.BWORK_BRIDGE = path.join(work, 'bridge.sock');
    mkdirSync(path.join(work, 'profile'));
    execFileSync(bwork, ['bridge', 'install', '--profile', path.join(work, 'profile')], { env, stdio: 'ignore' });
    b = await browser(work, env, path.join(repo, 'extension'));
    await sleep(500);
    const popup = await b.openPage(`chrome-extension://${BWORK_EXT}/popup.html`);
    await popup.run(`document.getElementById('enabled').checked=true;document.getElementById('sites').value=${JSON.stringify(`127.0.0.1:${site.port}`)};document.getElementById('save').click()`);
    await sleep(600);
    const status = await popup.run(`document.getElementById('status').textContent`);
    if (!status.includes('Connected')) throw new Error(`bwork bridge: ${status}`);
    await popup.close();
    server = { command: bwork, args: ['mcp', '--browser', 'real'], env };
  } else if (tool === 'playwright-ext') {
    b = await browser(work, env, path.join(deps, 'pwext'));
    await sleep(500);
    const manage = await b.openPage(`chrome-extension://${PW_EXT}/manage.html`);
    await sleep(500);
    const token = await manage.run(`localStorage.getItem('auth-token')`);
    if (!token) throw new Error('no extension token');
    await manage.close();
    // The server opens the extension's connect page by running "the browser" with its URL. The
    // browser here is headless and already running, so the URL is handed to it over CDP.
    const shim = path.join(work, 'open-in-running-browser');
    writeFileSync(shim, `#!/bin/sh\nexec "${process.execPath}" "${path.join(repo, 'bench/compare/open-url.mjs')}" "${b.profile}" "$@"\n`);
    chmodSync(shim, 0o755);
    server = { command: process.execPath, args: [path.join(deps, 'npm/node_modules/@playwright/mcp/cli.js'), '--extension', '--executable-path', shim], env: { ...env, PLAYWRIGHT_MCP_EXTENSION_TOKEN: token, PWTEST_EXTENSION_USER_DATA_DIR: b.profile } };
  } else {
    b = await browser(work, env);
    const url = `http://127.0.0.1:${b.port}`;
    if (tool === 'playwright') server = { command: process.execPath, args: [path.join(deps, 'npm/node_modules/@playwright/mcp/cli.js'), '--cdp-endpoint', url], env };
    if (tool === 'devtools') server = { command: process.execPath, args: [path.join(deps, 'npm/node_modules/chrome-devtools-mcp/out/Default/gen/src/bin/chrome-devtools-mcp.js'), '--browserUrl', url, '--no-usage-statistics', '--no-performance-crux'], env: { ...env, CHROME_DEVTOOLS_MCP_NO_UPDATE_CHECKS: '1' } };
    if (tool === 'browser-use') {
      const name = `c${path.basename(work).slice(-6)}`;
      server = { command: path.join(deps, 'bu/bin/browser-use'), args: ['--cli-mcp'], env: { ...env, BU_CDP_URL: url, BU_NAME: name, BH_RUNTIME_DIR: work, ANONYMIZED_TELEMETRY: 'false', BROWSER_USE_NO_UPDATE_CHECK: '1' } };
      // Its daemon outlives the server; only the one this scratch directory started is ended.
      cleanups.push(() => { try { execFileSync('pkill', ['-f', `browser_harness.daemon.*${name}`]); } catch {} });
    }
  }
  server.cwd = work;
  const close = async () => {
    await b.close();
    for (const c of cleanups) c();
    await sleep(200);
    rmSync(work, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  };
  return { work, browser: b, server, close };
}

/** A line-delimited JSON-RPC client for an MCP server on stdio. */
export async function connect({ command, args, env, cwd }) {
  const child = spawn(command, args, { env, cwd, stdio: ['pipe', 'pipe', 'pipe'] });
  let buffer = '', stderr = '', next = 0;
  const waiting = new Map();
  child.stderr.on('data', (d) => (stderr += d));
  child.stdout.on('data', (d) => {
    buffer += d;
    for (let at; (at = buffer.indexOf('\n')) >= 0; buffer = buffer.slice(at + 1)) {
      let message;
      try { message = JSON.parse(buffer.slice(0, at)); } catch { continue; }
      if (message.method === 'roots/list') child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id: message.id, result: { roots: [] } }) + '\n');
      else waiting.get(message.id)?.(message);
    }
  });
  const ask = (method, params = {}) => new Promise((ok, no) => {
    const id = ++next;
    const timer = setTimeout(() => no(new Error(`${method} timed out: ${stderr.slice(-600)}`)), 60000);
    waiting.set(id, (m) => { clearTimeout(timer); m.error ? no(new Error(m.error.message)) : ok(m.result); });
    child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n');
  });
  const init = await ask('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'compare', version: '1' } });
  child.stdin.write(JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }) + '\n');
  const call = async (name, args = {}) => {
    const result = await ask('tools/call', { name, arguments: args });
    const text = (result.content ?? []).filter((c) => c.type === 'text').map((c) => c.text).join('\n');
    if (result.isError) throw new Error(`${name}: ${text.slice(0, 500)}`);
    return text;
  };
  const close = async () => {
    const gone = new Promise((ok) => (child.exitCode !== null ? ok() : child.once('exit', ok)));
    child.stdin.end();
    const timer = setTimeout(() => child.kill('SIGKILL'), 3000);
    await gone;
    clearTimeout(timer);
  };
  return { init, call, list: async () => (await ask('tools/list')).tools, close };
}
