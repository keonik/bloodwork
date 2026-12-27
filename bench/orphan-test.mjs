// Kills bwork while its browser is starting and checks that the browser goes too.
// Needs `blood build` and `build/bwork install headless-shell`. Run from the repo root:
//   node bench/orphan-test.mjs [path to bwork]
// The browser is run through a script that writes down its own PID before becoming the browser,
// so every check is on a PID this test started. Nothing is looked up or killed by name.
import { spawn } from 'node:child_process';
import { chmodSync, existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const bwork = path.resolve(process.argv[2] ?? 'build/bwork');
const browsers = process.env.BWORK_BROWSERS ?? path.join(os.homedir(), '.cache/bwork/browsers');
const real = readFileSync(path.join(browsers, 'headless-shell.path'), 'utf8').trim();
const work = mkdtempSync('/tmp/bwork-orphan.');
const sleep = (ms) => new Promise((ok) => setTimeout(ok, ms));
const alive = (pid) => { try { process.kill(pid, 0); return true; } catch { return false; } };
const until = async (test, ms) => { const end = Date.now() + ms; while (!test()) { if (Date.now() > end) return false; await sleep(2); } return true; };
let failures = 0;

// `then`: what the script does after noting its PID. `delay`: ms from that note to the kill.
async function trial(name, then, signal, delay) {
  const dir = mkdtempSync(path.join(work, 'run.'));
  const note = path.join(dir, 'pid');
  const bin = path.join(dir, 'browser');
  writeFileSync(bin, `#!/bin/sh\necho $$ > '${note}.new'; mv '${note}.new' '${note}'\n${then}\n`);
  chmodSync(bin, 0o755);
  const state = path.join(dir, 'state');
  const child = spawn(bwork, ['mcp', '--browser', bin], { env: { ...process.env, BWORK_DIR: state }, stdio: ['pipe', 'ignore', 'ignore'] });
  const closed = new Promise((ok) => child.on('close', ok));
  const started = await until(() => existsSync(note), 10_000);
  const pid = started ? Number(readFileSync(note, 'utf8')) : 0;
  if (delay) await sleep(delay);
  child.kill(signal);
  await closed;
  const gone = started && (await until(() => !alive(pid), 5000));
  const clean = await until(() => !existsSync(state) || !readdirSync(state).some((f) => f.startsWith('profile-')), 5000);
  if (started && !gone) process.kill(pid, 'SIGKILL');
  const ok = started && gone && clean;
  if (!ok) failures++;
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}, ${signal} after ${delay} ms${started ? (gone ? '' : ': browser still running') : ': browser never started'}${clean ? '' : ': profile left behind'}`);
}

const runs = [];
for (const signal of ['SIGKILL', 'SIGTERM']) {
  // Never opens its port, so bwork is certain to be waiting for it when it dies.
  runs.push(() => trial('browser stuck starting', 'exec sleep 60', signal, 0));
  for (const delay of [0, 10, 30, 60, 100, 400]) runs.push(() => trial('headless shell', `exec '${real}' "$@"`, signal, delay));
}
// A few at a time: most of each trial is waiting.
await Promise.all([0, 1, 2].map(async () => { while (runs.length) await runs.shift()(); }));
rmSync(work, { recursive: true, force: true });
console.log(failures ? `${failures} failed` : 'all passed');
process.exit(failures ? 1 : 0);
