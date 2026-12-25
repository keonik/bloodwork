#!/bin/sh
# The headless engine against headless Chrome on server-rendered pages. Run from the repo root
# after `blood build bloodwork.main -o build/bwork` and `build/bwork install headless-shell`.
set -eu
log=$(mktemp)
node examples/serve.mjs 0 > "$log" & server=$!
trap 'kill "$server"; rm -f "$log"' EXIT
sleep 0.5
base=http://127.0.0.1:$(cat "$log")
calm() {
  while [ "$(sysctl -n vm.loadavg | awk '{print ($3 >= 6)}')" = 1 ]; do sleep 30; done
}
for br in headless headless-shell chrome; do
  calm; printf '%s, one test      ' "$br"; python3 -I bench/measure.py 9 build/bwork test --no-daemon --browser $br --base $base bench/static1.bwork
  for j in 1 4; do
    calm; printf '%s, 50 tests -j %s ' "$br" "$j"; python3 -I bench/measure.py 3 build/bwork test --no-daemon --browser $br -j $j --base $base bench/static50.bwork
  done
  calm; echo "$br, operations"; build/bwork bench $base --browser $br
done
# `ps` sampling misses a process this short-lived.
for f in static1 static50; do /usr/bin/time -l build/bwork test --browser headless --base $base bench/$f.bwork; done
