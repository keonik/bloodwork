#!/bin/sh
cd "$(dirname "$0")/../.." || exit 1
echo "start $(date '+%F %T %Z') head $(git rev-parse --short HEAD) bwork $(shasum build/bwork | cut -c1-12) load $(sysctl -n vm.loadavg)"
node bench/compare/direct.mjs
echo "direct exit $?"
node bench/compare/agent.mjs
echo "agent exit $?"
echo "end $(date '+%F %T %Z') load $(sysctl -n vm.loadavg)"
