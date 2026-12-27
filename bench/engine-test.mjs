// `--browser blood-browser` picks that engine, nothing else does, and its absence is said plainly.
// Needs `blood build`, `build/bwork install blood-browser`, an installed Chrome or Chromium, and
// Node 22+. Run from the repo root: node bench/engine-test.mjs [path to bwork]
import { spawn, spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const bwork = path.resolve(process.argv[2] ?? 'build/bwork');
const installed = process.env.BWORK_BROWSERS ?? path.join(os.homedir(), '.cache/bwork/browsers');
const real = readFileSync(path.join(installed, 'blood-browser.path'), 'utf8').trim();
const work = mkdtempSync('/tmp/bwork-engine.');
const sleep = (ms) => new Promise((ok) => setTimeout(ok, ms));
let failures = 0;
const check = (ok, what, detail = '') => { if (!ok) failures++; console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}${ok ? '' : '  ' + detail}`); };

// A home, a PATH and a browsers directory that hold no Blood Browser.
const home = path.join(work, 'home');
const browsers = path.join(work, 'browsers');
const onPath = path.join(work, 'bin');
for (const d of [home, browsers, onPath, path.join(home, '.local/bin')]) mkdirSync(d, { recursive: true });
const env = { HOME: home, PATH: `${onPath}:/usr/bin:/bin`, BWORK_BROWSERS: browsers, BWORK_DIR: path.join(work, 'state'), USER: os.userInfo().username };
const run = (...args) => {
  const r = spawnSync(bwork, args, { env, encoding: 'utf8', timeout: 60_000 });
  return { code: r.status, out: r.stdout + r.stderr };
};
const is = (r, code, part, what) => check(r.code === code && r.out.includes(part), what, `exit ${r.code}: ${r.out.trim().slice(0, 300)}`);

const server = spawn('node', ['examples/serve.mjs', '0'], { stdio: ['ignore', 'pipe', 'inherit'] });
let daemon;
try {
  const port = Number(await new Promise((ok) => server.stdout.once('data', ok)));
  const base = `http://127.0.0.1:${port}`;
  const file = (name, js) => {
    const at = path.join(work, `${name}.bwork`);
    writeFileSync(at, `test "${name}"\n  goto /\n  expect js "${js}"\n`);
    return at;
  };
  const isBlood = file('runs on blood-browser', "navigator.userAgent.includes('blood-browser')");
  const isNot = file('runs on something else', "!navigator.userAgent.includes('blood-browser')");
  const test = (...args) => run('test', '--base', base, ...args);

  const missing = 'blood-browser is not installed. `bwork install blood-browser`';
  is(test('--browser', 'blood-browser', isBlood), 2, missing, 'missing: test says so and exits 2');
  is(run('mcp', '--browser', 'blood-browser'), 2, missing, 'missing: mcp says so');
  check(!run('browsers').out.includes('blood-browser'), 'missing: browsers does not list it');

  // The engine under test is a script that notes each launch and then becomes Blood Browser.
  const log = path.join(work, 'launches');
  const shim = path.join(work, 'blood-browser');
  writeFileSync(shim, `#!/bin/sh\n[ "$1" = --version ] || echo launch >> '${log}'\nexec '${real}' "$@"\n`);
  chmodSync(shim, 0o755);
  const launches = () => (existsSync(log) ? readFileSync(log, 'utf8').split('\n').filter(Boolean).length : 0);

  for (const [where, link] of [['PATH', path.join(onPath, 'blood-browser')], ['~/.local/bin', path.join(home, '.local/bin/blood-browser')]]) {
    symlinkSync(shim, link);
    is(run('browsers'), 0, `blood-browser\t${link}`, `found in ${where}`);
    rmSync(link);
  }
  writeFileSync(path.join(browsers, 'blood-browser.path'), shim);

  is(test('--browser', 'blood-browser', isBlood), 0, 'green here is not green in Chrome', 'flag: runs on Blood Browser and says it is experimental');
  check(launches() > 0, 'flag: Blood Browser was launched');
  let before = launches();
  is(test(isNot), 0, '0 failed', 'no flag: runs on another browser');
  check(launches() === before, 'no flag: Blood Browser was not launched');

  is(test('--browser', 'blood-browser', '--headed', isBlood), 2, 'has no window to show', '--headed is refused');
  is(run('record', base, '-o', path.join(work, 'r.bwork'), '--browser', 'blood-browser'), 2, 'has no window to record', 'record is refused');

  daemon = spawn(bwork, ['serve', '-j', '1', '--browser', 'blood-browser'], { env, stdio: 'ignore' });
  for (let i = 0; i < 500 && !existsSync(path.join(env.BWORK_DIR, 'daemon.sock')); i++) await sleep(10);
  before = launches();
  is(test('--browser', 'blood-browser', isBlood), 0, '0 failed', 'daemon: used when asked for by name');
  check(launches() === before, 'daemon: no second Blood Browser was launched');
  is(test(isNot), 0, '0 failed', 'daemon: not used without the flag');
  run('stop');
} finally {
  daemon?.kill();
  server.kill();
  rmSync(work, { recursive: true, force: true });
}
console.log(failures ? `${failures} failed` : 'all passed');
process.exit(failures ? 1 : 0);
