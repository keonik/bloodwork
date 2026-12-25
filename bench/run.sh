#!/bin/sh
# Installs Playwright and Puppeteer under /tmp, runs every benchmark, and removes them again.
# Run from the repo root after `blood build bloodwork.main -o build/bwork`.
set -eu
repo=$(pwd)
work=$(mktemp -d /tmp/bwork-bench.XXXXXX)
export BWORK_DIR="$work/state"
server=""
cleanup() {
  [ -x "$repo/build/bwork" ] && "$repo/build/bwork" stop >/dev/null 2>&1 || true
  [ -n "$server" ] && kill "$server" 2>/dev/null || true
  rm -rf "$work"
}
trap cleanup EXIT

calm() {
  while [ "$(sysctl -n vm.loadavg | awk '{print ($3 >= 6)}')" = 1 ]; do
    echo "load above 6, waiting: $(sysctl -n vm.loadavg)" >&2
    sleep 30
  done
  echo "load: $(sysctl -n vm.loadavg)"
}

(cd "$work" && npm init -y >/dev/null && PUPPETEER_SKIP_DOWNLOAD=1 npm install --silent --no-audit --no-fund playwright @playwright/test puppeteer >/dev/null)
cp bench/baseline.mjs bench/suite.spec.mjs "$work/"
cat > "$work/pw.config.mjs" <<CFG
export default { testDir: '.', reporter: 'null', fullyParallel: true, use: { launchOptions: { executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' } } };
CFG
node examples/serve.mjs 8765 & server=$!
base=http://127.0.0.1:8765
sleep 0.5

# Wall time of one command, in ms, median of N runs.
median() {
  n=$1; shift
  node -e '
    const { execFileSync } = require("child_process");
    const [n, cwd, ...cmd] = process.argv.slice(1);
    const xs = [];
    for (let i = 0; i < Number(n); i++) {
      const t = performance.now();
      execFileSync(cmd[0], cmd.slice(1), { stdio: "ignore", cwd });
      xs.push(performance.now() - t);
    }
    xs.sort((a, b) => a - b);
    console.log(`median ${xs[Math.floor(xs.length / 2)].toFixed(0)}ms  min ${xs[0].toFixed(0)}ms  max ${xs[xs.length - 1].toFixed(0)}ms (n=${n})`);
  ' "$n" "$PWD" "$@"
}

calm; echo "== operations: bwork"; build/bwork bench $base
for tool in playwright puppeteer; do
  calm; echo "== operations: $tool"; (cd "$work" && node baseline.mjs $tool ops $base)
done

calm; echo "== one test, cold process"
printf 'bwork      '; median 7 "$repo/build/bwork" test --no-daemon --base $base "$repo/bench/one.bwork"
cd "$work"
printf 'playwright  '; median 7 node baseline.mjs playwright one $base
printf 'puppeteer   '; median 7 node baseline.mjs puppeteer one $base

for j in 1 4; do
  calm; echo "== 50-test suite, $j workers"
  printf 'bwork (cold)             '; median 3 "$repo/build/bwork" test --no-daemon -j $j --base $base "$repo/bench/suite50.bwork"
  "$repo/build/bwork" serve 2>/dev/null & sleep 1.5
  printf 'bwork (warm daemon)      '; median 5 "$repo/build/bwork" test -j $j --base $base "$repo/bench/suite50.bwork"
  "$repo/build/bwork" stop; sleep 0.5
  printf 'playwright library        '; median 3 node baseline.mjs playwright suite $base $j
  printf 'puppeteer                 '; median 3 node baseline.mjs puppeteer suite $base $j
  printf '@playwright/test runner   '; BASE=$base median 3 npx playwright test suite.spec.mjs --workers=$j --config=pw.config.mjs
done
