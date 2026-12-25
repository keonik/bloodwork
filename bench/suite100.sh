#!/bin/sh
# 100 tests over five small app flows: bwork against @playwright/test, same browser binary.
# Run from the repo root after `blood build bloodwork.main -o build/bwork` and
# `build/bwork install headless-shell`. Installs Playwright under /tmp and removes it again.
set -eu
repo=$(pwd)
work=$(mktemp -d /tmp/bwork-pw.XXXXXX)
node examples/serve.mjs 0 > "$work/port" & server=$!
trap 'kill "$server"; rm -rf "$work"' EXIT
sleep 0.5
base=http://127.0.0.1:$(cat "$work/port")
node bench/gen-suite100.mjs "$work"
(cd "$work" && npm init -y >/dev/null && npm install --silent --no-audit --no-fund @playwright/test >/dev/null)
echo "export default { testDir: '.', testMatch: 'suite100.spec.mjs', reporter: 'null', fullyParallel: true, use: { launchOptions: { executablePath: process.env.EXE } } };" > "$work/pw.config.mjs"
dir=${BWORK_BROWSERS:-$HOME/.cache/bwork/browsers}
calm() {
  while [ "$(sysctl -n vm.loadavg | awk '{print ($3 >= 6)}')" = 1 ]; do sleep 30; done
}
for br in chrome headless-shell; do
  if [ $br = chrome ]; then exe="/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"; else exe=$(cat "$dir/headless-shell.path"); fi
  for j in 1 4; do
    calm; printf '%s -j %s bwork      ' "$br" "$j"; python3 -I bench/measure.py 3 build/bwork test --no-daemon --browser $br -j $j --base "$base" "$work/suite100.bwork"
    calm; printf '%s -j %s playwright ' "$br" "$j"; (cd "$work" && BASE=$base EXE="$exe" python3 -I "$repo/bench/measure.py" 3 node_modules/.bin/playwright test -c pw.config.mjs --workers=$j)
  done
done
