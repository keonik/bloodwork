#!/bin/sh
# Blood Browser against Google Chrome and Chrome's headless shell: every suite passes or fails on
# each, then wall time and peak memory. Run from the repo root after
# `blood build bloodwork.main -o build/bwork`, `build/bwork install blood-browser` and
# `build/bwork install headless-shell`.
set -eu
work=$(mktemp -d /tmp/bwork-bb.XXXXXX)
export BWORK_DIR="$work/state"
node examples/serve.mjs 0 > "$work/port" & server=$!
trap 'kill "$server"; wait "$server" 2>/dev/null || true; rm -rf "$work"' EXIT
sleep 0.5
base=http://127.0.0.1:$(cat "$work/port")
node bench/gen-suite100.mjs "$work"
calm() {
  while [ "$(sysctl -n vm.loadavg | awk '{print ($3 >= 6)}')" = 1 ]; do sleep 30; done
}
engines="chrome headless-shell blood-browser"
# Wall time and memory; bwork's notes on stderr are shown only if the run fails.
measure() {
  python3 -I bench/measure.py "$@" 2> "$work/err" || { cat "$work/err"; exit 1; }
}

echo "== suites"
for br in $engines; do
  for f in examples/static.bwork examples/core.bwork examples/smoke.bwork examples/actions.bwork bench/suite50.bwork bench/static50.bwork "$work/suite100.bwork"; do
    calm
    result=$(build/bwork test --no-daemon --browser $br --base "$base" "$f" 2>&1) && state=pass || state=FAIL
    printf '%s %-14s %-16s %s\n' $state $br "$(basename "$f")" "$(printf '%s\n' "$result" | tail -1)"
    [ $state = pass ] || printf '%s\n' "$result"
  done
  calm
  result=$(build/bwork test --no-daemon --browser $br --base "$base" --shot "$work/video-$br" --pace 0 examples/core.bwork 2>&1) && state=pass || state=FAIL
  printf '%s %-14s %-16s %s videos\n' $state $br "core, --shot" "$(ls "$work/video-$br" | grep -c 'mp4$')"
done

echo "== one static test, new process (n=9)"
for br in $engines; do
  calm; printf '%-14s      ' $br; measure 9 build/bwork test --no-daemon --browser $br --base "$base" bench/static1.bwork
done
for suite in bench/static50.bwork "$work/suite100.bwork"; do
  for j in 1 4; do
    echo "== $(basename "$suite"), -j $j (n=5)"
    for br in $engines; do
      calm; printf '%-14s      ' $br; measure 5 build/bwork test --no-daemon --browser $br -j $j --base "$base" "$suite"
    done
  done
done
for br in $engines; do calm; echo "== operations: $br"; build/bwork bench "$base" --browser $br; done
echo "load at end: $(sysctl -n vm.loadavg)"
