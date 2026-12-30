#!/bin/sh
# Installs the other tools, at the versions compared, into a scratch directory (BWCMP_DIR, default
# /tmp/bwcmp). Bloodwork is built from this repo, and every tool drives bwork's downloaded Chromium.
set -eu
dir=${BWCMP_DIR:-/tmp/bwcmp}
repo=$(cd "$(dirname "$0")/../.." && pwd)
(cd "$repo" && blood build bloodwork.main -o build/bwork && build/bwork install chromium)
mkdir -p "$dir/npm" "$dir/pwext" "$dir/crx"
npm install --prefix "$dir/npm" --ignore-scripts --no-audit --no-fund @playwright/mcp@0.0.88 chrome-devtools-mcp@1.17.0
uv venv -p 3.12 "$dir/bu"
uv pip install -p "$dir/bu/bin/python" browser-use==1.0.12
# The Playwright extension as the Web Store ships it (the store decides the version: 0.7.0 when measured).
curl -fsSL -o "$dir/crx/pw.crx" "https://clients2.google.com/service/update2/crx?response=redirect&prodversion=159.0.0.0&acceptformat=crx2,crx3&x=id%3Dmmlmfjhmonkocbjadbfplnigmagldckm%26installsource%3Dondemand%26uc"
# A CRX is a zip behind a header, which unzip warns about and steps over.
unzip -q -o "$dir/crx/pw.crx" -d "$dir/pwext" || [ $? -eq 1 ]
