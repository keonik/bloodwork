#!/bin/sh
# Fetches and builds the app under test: the RealWorld ("Conduit") Angular front end and its
# Nitro + Prisma + SQLite backend, at pinned commits, with no traffic leaving the machine.
# usage: bench/linux/setup-app.sh DIR PLAYWRIGHT_VERSION     (needs git, bun, node, curl)
set -eu
dir=$1
pw=$2
mkdir -p "$dir"
fetch() {
  git init -q "$dir/$1"
  git -C "$dir/$1" fetch -q --depth 1 "https://github.com/realworld-apps/$2.git" "$3"
  git -C "$dir/$1" checkout -q FETCH_HEAD
}
fetch front angular-realworld-example-app a7a19c511b0b25aab1d929a4c0fe6ba55aaeff5c
fetch back nitro-prisma-zod-realworld-example-app 80a168e455e78cb6f8c17f2d87af4a9ff3616b35
git -C "$dir/front" submodule update -q --init --depth 1

cd "$dir/back"
bun install --frozen-lockfile >/dev/null
bun run prepare >/dev/null
bun run db:generate >/dev/null
DATABASE_URL="file:$dir/empty.db" bun run db:push >/dev/null
JWT_SECRET=bench bun run build >/dev/null

cd "$dir/front"
# API on the same origin; the icon font served locally (delete icons have no size without it);
# web fonts dropped.
sed -i.bak 's#https://api.realworld.show/api#/api#' src/app/core/interceptors/api.interceptor.ts
node -e 'const fs=require("fs"),f="src/index.html";fs.writeFileSync(f,fs.readFileSync(f,"utf8").replace("//code.ionicframework.com/ionicons/2.0.1/css/","/ionicons/css/").replace(/<link\s+href="\/\/fonts\.googleapis[^>]*>/,""))'
bun install --frozen-lockfile >/dev/null
bun add -d "@playwright/test@$pw" "playwright@$pw" >/dev/null
bun run build >/dev/null
out=dist/angular-conduit/browser
mkdir -p $out/ionicons/css $out/ionicons/fonts
curl -fsSL https://code.ionicframework.com/ionicons/2.0.1/css/ionicons.min.css -o $out/ionicons/css/ionicons.min.css
curl -fsSL https://code.ionicframework.com/ionicons/2.0.1/fonts/ionicons.ttf -o $out/ionicons/fonts/ionicons.ttf

# The specs Playwright runs: upstream's, with four edits so the two tools face the same test.
rm -rf e2e && cp -R realworld/specs/e2e e2e
# 1. the hard-coded public API URLs.  2. every explicit wait limit is bwork's one limit, 5 s.
# 3. unique users, titles and tags when workers run in parallel.
sed -i.bak "s#'https://api.realworld.show/api/tags'#\`\${process.env.API_BASE}/tags\`#" e2e/health.spec.ts
sed -i.bak "s#^const API_BASE = 'https://api.realworld.show/api';#const API_BASE = process.env.API_BASE;#" e2e/error-handling.spec.ts e2e/user-fetch-errors.spec.ts
sed -i.bak -E 's/timeout: [0-9]+ \}/timeout: 5000 }/g' e2e/*.spec.ts e2e/helpers/*.ts
sed -i.bak 's/const timestamp = Date.now();/const timestamp = `${Date.now()}${process.env.TEST_WORKER_INDEX}`;/' e2e/helpers/auth.ts e2e/helpers/articles.ts
sed -i.bak 's/`pag${Date.now()}`/`pag${Date.now()}${process.env.TEST_WORKER_INDEX}`/' e2e/*.spec.ts
# 4. one assertion matches two links and fails under strict mode on every run; take the first.
sed -i.bak "s#expect(page2.locator('a\[href=\"/login\"\]')).toBeVisible()#expect(page2.locator('a[href=\"/login\"]').first()).toBeVisible()#" e2e/comments.spec.ts
find e2e src -name '*.bak' -delete
