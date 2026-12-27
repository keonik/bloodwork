// Runs both tools over one suite, alternating, and appends one JSON line per run.
// usage: node bench/linux/run.mjs --suite suite100|app --work DIR --bwork BIN --exe BROWSER --browser LABEL
//        --jobs N --video off|on --reps N --out FILE.jsonl
// --work holds an @playwright/test install for suite100 (node_modules), or setup-app.sh's output for app.
import { spawn, execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync, appendFileSync, readdirSync, rmSync, mkdirSync, copyFileSync, existsSync } from 'node:fs';
import { createConnection, createServer } from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const repo = path.resolve(here, '../..');
const args = {};
for (let i = 2; i < process.argv.length; i += 2) args[process.argv[i].slice(2)] = process.argv[i + 1];
const { suite, exe, browser } = args;
const work = path.resolve(args.work), bwork = path.resolve(args.bwork), out = path.resolve(args.out);
const jobs = Number(args.jobs), reps = Number(args.reps), video = args.video === 'on';
const scratch = path.join(work, 'scratch');
mkdirSync(scratch, { recursive: true });

const freePort = () => new Promise((ok) => { const s = createServer().listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => ok(port)); }); });
const listening = (port) => new Promise((ok, no) => {
  const end = Date.now() + 20000;
  const go = () => { const c = createConnection(port, '127.0.0.1', () => { c.end(); ok(); }); c.on('error', () => (Date.now() > end ? no(new Error(`nothing on ${port}`)) : setTimeout(go, 50))); };
  go();
});
const start = (cmd, argv, opts = {}) => spawn(cmd, argv, { stdio: ['ignore', 'ignore', 'inherit'], ...opts });
const stop = (child) => new Promise((ok) => { if (child.exitCode !== null) return ok(); child.on('exit', ok); child.kill('SIGKILL'); });

// The server, brought up fresh for every run: the app starts each one from the same seeded database.
let port, servers = [], appDir;
async function up() {
  port = await freePort();
  if (suite === 'suite100') {
    servers = [start('node', [path.join(repo, 'examples/serve.mjs'), String(port)])];
    return listening(port);
  }
  const api = await freePort(), db = path.join(scratch, 'run.db'), seeded = path.join(work, 'seeded.db');
  const backend = (file) => start('bun', [path.join(work, 'back/.output/server/index.mjs')], { cwd: path.join(work, 'back'), env: { ...process.env, PORT: String(api), HOST: '127.0.0.1', NITRO_PORT: String(api), NITRO_HOST: '127.0.0.1', JWT_SECRET: 'bench', DATABASE_URL: `file:${file}` } });
  if (!existsSync(seeded)) {
    copyFileSync(path.join(work, 'empty.db'), db);
    const b = backend(db);
    await listening(api);
    execFileSync('node', [path.join(here, 'seed.mjs'), `http://127.0.0.1:${api}/api`], { stdio: 'inherit' });
    await stop(b);
    copyFileSync(db, seeded);
  }
  for (const f of [db, `${db}-wal`, `${db}-shm`, `${db}-journal`]) rmSync(f, { force: true });
  copyFileSync(seeded, db);
  servers = [backend(db), start('node', [path.join(here, 'serve-app.mjs'), path.join(work, 'front/dist/angular-conduit/browser'), String(port), String(api)])];
  await listening(api);
  await listening(port);
}
const down = () => Promise.all(servers.map(stop));

// Memory of the command's whole process tree, sampled. PSS splits shared pages between their
// users; RSS counts them once per process. macOS has no PSS, so there it is RSS twice.
function sample(root) {
  const kids = new Map(), rss = new Map();
  const add = (pid, ppid) => (kids.get(ppid) ?? kids.set(ppid, []).get(ppid)).push(pid);
  const linux = process.platform === 'linux';
  if (linux) {
    for (const d of readdirSync('/proc')) {
      if (!/^\d+$/.test(d)) continue;
      try { const s = readFileSync(`/proc/${d}/stat`, 'utf8'); add(Number(d), Number(s.slice(s.lastIndexOf(')') + 2).split(' ')[1])); } catch {}
    }
  } else {
    for (const l of execFileSync('ps', ['-axo', 'pid=,ppid=,rss=']).toString().trim().split('\n')) {
      const [pid, ppid, r] = l.trim().split(/\s+/).map(Number);
      add(pid, ppid); rss.set(pid, r);
    }
  }
  let r = 0, p = 0;
  const todo = [root];
  while (todo.length) {
    const pid = todo.pop();
    todo.push(...(kids.get(pid) ?? []));
    if (!linux) { r += rss.get(pid) ?? 0; p += rss.get(pid) ?? 0; continue; }
    try {
      const m = readFileSync(`/proc/${pid}/smaps_rollup`, 'utf8');
      r += Number(/^Rss:\s+(\d+)/m.exec(m)[1]);
      p += Number(/^Pss:\s+(\d+)/m.exec(m)[1]);
    } catch {}
  }
  return [r / 1024, p / 1024];
}

function timed(cmd, argv, opts) {
  return new Promise((ok) => {
    const began = process.hrtime.bigint();
    const child = spawn(cmd, argv, { ...opts, stdio: ['ignore', 'pipe', 'pipe'] });
    let stdout = '', stderr = '', rss = 0, pss = 0;
    child.stdout.on('data', (d) => (stdout += d));
    child.stderr.on('data', (d) => (stderr += d));
    const poll = setInterval(() => { const [r, p] = sample(child.pid); rss = Math.max(rss, r); pss = Math.max(pss, p); }, 250);
    const limit = setTimeout(() => child.kill('SIGKILL'), 20 * 60000);
    child.on('close', (code, signal) => {
      clearInterval(poll); clearTimeout(limit);
      ok({ wall_ms: Number(process.hrtime.bigint() - began) / 1e6, exit: code ?? signal, peak_rss_mb: Math.round(rss), peak_pss_mb: Math.round(pss), stdout, stderr });
    });
  });
}

const videos = (dir, ext) => !existsSync(dir) ? [] : readdirSync(dir, { recursive: true }).filter((f) => f.endsWith(ext)).map((f) => path.join(dir, f));
const seconds = (files) => Math.round(files.reduce((s, f) => s + Number(execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', f]).toString()), 0) * 10) / 10;
const probe = (file) => execFileSync('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=codec_name,width,height,r_frame_rate:format=duration', '-of', 'csv=p=0', file]).toString().trim().replace(/\n/g, ',');

async function runBwork(record) {
  const file = path.join(work, suite === 'app' ? 'ported.bwork' : 'suite100.bwork');
  const shot = path.join(scratch, 'bwork-video'), artifacts = path.join(scratch, 'bwork-artifacts');
  rmSync(shot, { recursive: true, force: true });
  rmSync(artifacts, { recursive: true, force: true });
  const r = await timed(bwork, ['test', '--no-daemon', '--browser', exe, '-j', String(jobs), '--timeout', '5000', '--artifacts', artifacts,
    ...(record ? ['--shot', shot, '--pace', '0'] : []), '--base', `http://127.0.0.1:${port}`, file], {});
  const tests = {}, errors = {};
  const lines = r.stdout.replace(/\x1b\[[0-9;]*m/g, '').split('\n');
  lines.forEach((l, i) => {
    let m;
    if ((m = /^ok\s+[\d.]+ms\s+\(context [\d.]+ms\)\s+(.*)$/.exec(l))) tests[m[1]] = true;
    else if ((m = /^FAIL [\d.]+ms\s+(.*)$/.exec(l))) { tests[m[1]] = false; errors[m[1]] = lines[i + 1]?.trim().slice(0, 300); }
  });
  const found = videos(shot, '.mp4');
  return { ...r, tests, errors, videos: found.length, video_sample: found.length ? probe(found[0]) : '', video_s: seconds(found) };
}

async function runPlaywright(mode) {
  const dir = path.join(work, suite === 'app' ? 'front' : '.');
  const results = path.join(scratch, 'pw-results'), report = path.join(scratch, 'pw.json');
  rmSync(results, { recursive: true, force: true });
  rmSync(report, { force: true });
  const size = mode === 'on' ? ", size: { width: 1280, height: 720 }" : '';
  const videoUse = mode === 'off' ? "'off'" : `{ mode: 'on'${size} }`;
  const common = `launchOptions: { executablePath: ${JSON.stringify(exe)}, chromiumSandbox: true }, video: ${videoUse}, screenshot: 'only-on-failure', trace: 'off'`;
  const config = suite === 'app'
    ? `import { defineConfig, devices } from '@playwright/test';
import { baseConfig } from './e2e/playwright.base';
export default defineConfig({ ...baseConfig, testDir: './e2e', retries: 0, reporter: 'json', outputDir: ${JSON.stringify(results)},
  use: { ...baseConfig.use, baseURL: 'http://127.0.0.1:${port}' },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'], ${common} } }] });\n`
    : `export default { testDir: '.', testMatch: 'suite100.spec.mjs', reporter: 'json', fullyParallel: true, outputDir: ${JSON.stringify(results)}, use: { ${common} } };\n`;
  writeFileSync(path.join(dir, 'bench.config.' + (suite === 'app' ? 'ts' : 'mjs')), config);
  // The app's set is the ported one: upstream's test:e2e (no @security), less what needs mocking.
  const select = suite !== 'app' || args.all ? (suite === 'app' ? ['--grep-invert', '@security'] : [])
    : ['--grep-invert', '@security|returns 200 instead of 204|Error Handling|User Fetch Errors'];
  const r = await timed('node', [path.join(dir, 'node_modules/@playwright/test/cli.js'), 'test', '-c', 'bench.config.' + (suite === 'app' ? 'ts' : 'mjs'), `--workers=${jobs}`,
    ...(suite === 'app' && jobs > 1 ? ['--fully-parallel'] : []), ...select],
    { cwd: dir, env: { ...process.env, BASE: `http://127.0.0.1:${port}`, API_BASE: `http://127.0.0.1:${port}/api`, PLAYWRIGHT_JSON_OUTPUT_NAME: report } });
  const tests = {}, errors = {};
  const walk = (s, file) => {
    for (const spec of s.specs ?? []) {
      const res = spec.tests[0].results[0];
      if (!res || res.status === 'skipped') continue;
      const name = suite === 'app' ? `${path.basename(spec.file).replace('.spec.ts', '')}: ${spec.title}` : spec.title;
      tests[name] = res.status === 'passed';
      if (!tests[name]) errors[name] = (res.error?.message ?? res.status).replace(/\x1b\[[0-9;]*m/g, '').slice(0, 300);
    }
    for (const c of s.suites ?? []) walk(c, file);
  };
  try { for (const s of JSON.parse(readFileSync(report, 'utf8')).suites) walk(s); } catch (e) { errors.report = String(e); }
  const found = videos(results, '.webm');
  return { ...r, tests, errors, videos: found.length, video_sample: found.length ? probe(found[0]) : '', video_s: seconds(found) };
}

const arms = video
  ? { bwork: () => runBwork(true), playwright: () => runPlaywright('on'), 'playwright-default-size': () => runPlaywright('default') }
  : { bwork: () => runBwork(false), playwright: () => runPlaywright('off') };

if (suite === 'suite100') execFileSync('node', [path.join(repo, 'bench/gen-suite100.mjs'), work]);
else execFileSync('node', [path.join(here, 'port.mjs'), path.join(work, 'ported.bwork')]);

const names = args.only ? [args.only] : Object.keys(arms);
// Rep -1 warms the disk cache and is not recorded. The order rotates so drift hits every arm.
for (let rep = -1; rep < reps; rep++) {
  for (let k = 0; k < names.length; k++) {
    const tool = names[(k + Math.max(rep, 0)) % names.length];
    await up();
    const { stdout, stderr, ...r } = await arms[tool]();
    await down();
    const n = Object.keys(r.tests).length, failed = Object.values(r.tests).filter((ok) => !ok).length;
    console.log(`rep ${rep} ${tool}: ${(r.wall_ms / 1000).toFixed(2)} s, ${n} tests, ${failed} failed, exit ${r.exit}, peak PSS ${r.peak_pss_mb} MB${r.videos ? `, ${r.videos} videos, ${r.video_s} s of footage (${r.video_sample})` : ''}`);
    for (const [t, e] of Object.entries(r.errors).slice(0, rep < 1 ? 80 : 5)) console.log(`    ${t}: ${e}`);
    if (!n) console.log(stdout.slice(-3000), stderr.slice(-3000));
    if (rep >= 0) appendFileSync(out, JSON.stringify({ suite, browser, jobs, video: args.video, tool, rep, ...r }) + '\n');
  }
}
