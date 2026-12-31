#!/bin/sh
set -eu
dir=${BWCMP_DIR:-/tmp/bwcmp}
repo=$(cd "$(dirname "$0")/../.." && pwd)
(cd "$repo" && blood build bloodwork.main -o build/bwork && build/bwork install chromium)
mkdir -p "$dir/npm" "$dir/pwext" "$dir/crx"
npm install --prefix "$dir/npm" --ignore-scripts --no-audit --no-fund @playwright/mcp@0.0.88 chrome-devtools-mcp@1.17.0
uv venv -p 3.12 "$dir/bu"
uv pip install -p "$dir/bu/bin/python" browser-use==1.0.12
curl -fsSL -o "$dir/crx/pw.crx" "https://clients2.google.com/service/update2/crx?response=redirect&prodversion=159.0.0.0&acceptformat=crx2,crx3&x=id%3Dmmlmfjhmonkocbjadbfplnigmagldckm%26installsource%3Dondemand%26uc"
unzip -q -o "$dir/crx/pw.crx" -d "$dir/pwext" || [ $? -eq 1 ]
