#!/bin/sh
set -eu
repo=$(cd "$(dirname "$0")/.." && pwd)
binary=${1:-$repo/build/bwork}
work=$(mktemp -d /tmp/bwork-inst.XXXXXX)
host=""
cleanup() {
    [ -z "$host" ] || kill "$host" 2>/dev/null || true
    rm -rf "$work"
}
trap cleanup EXIT
home=$work/home
mkdir -p "$home/Library" "$work/tmp" "$work/shim" "$work/root-shim"
root=$home/.local/share/bwork
stable=$root/current/bwork
manifest="$home/Library/Application Support/Google/Chrome/NativeMessagingHosts/dev.bwork.bridge.json"
agent=$home/.stub-claude

cat > "$work/shim/claude" <<'STUB'
#!/bin/sh
state=$HOME/.stub-claude
case "$1 $2" in
    "mcp get") [ -f "$state" ] || exit 1; printf 'bwork:\n  Command: %s\n  Args: %s\n' "$(sed -n 1p "$state")" "$(sed -n 2p "$state")" ;;
    "mcp add") [ ! -f "$state" ] || exit 1; shift 6; command=$1; shift; printf '%s\n%s\n' "$command" "$*" > "$state" ;;
    "mcp remove") rm "$state" ;;
    *) exit 2 ;;
esac
STUB
printf '#!/bin/sh\necho 0\n' > "$work/root-shim/id"
chmod +x "$work/shim/claude" "$work/root-shim/id"

run() {
    env -i HOME="$home" TMPDIR="$work/tmp" PATH="$work/shim:/usr/bin:/bin:/usr/sbin:/sbin" BWORK_RELEASE_URL="file://$work/release" "$@"
}
install() { run /bin/sh "$work/release/install.sh" "$@" > "$work/out" 2>&1; }
refused() { if "$@" > "$work/out" 2>&1; then fail "expected a refusal: $*"; fi; }
fail() { echo "FAIL $1" >&2; cat "$work/out" >&2 2>/dev/null || true; exit 1; }
said() { grep -qF -- "$1" "$work/out" || fail "output should say: $1"; }
ok() { echo "ok   $1"; }
snapshot() { (cd "$home" && find . -type f -o -type l | sort); }
empty() { [ -z "$(snapshot)" ] || fail "$1: HOME should be empty, holds $(snapshot)"; ok "$1"; }

version=$("$binary" --version | sed -n 1p)
version=${version#bwork }
next=$version-next
mkdir "$work/next"
cp -R "$repo/package.blood" "$repo/package.lock" "$repo/src" "$repo/extension" "$work/next/"
sed -i '' "s/^pub const VERSION: str = \".*\"/pub const VERSION: str = \"$next\"/" "$work/next/src/name.blood"
store=abcdefghijklmnopabcdefghijklmnop
sed -i '' "s/^pub const STORE_ID: str = \".*\"/pub const STORE_ID: str = \"$store\"/" "$work/next/src/bridge.blood"
sed -i '' "s/\"version\": \".*\"/\"version\": \"$next\"/" "$work/next/extension/manifest.json"
(cd "$work/next" && blood pkg fetch >/dev/null && blood build bloodwork.main -o build/bwork >/dev/null)
sh "$repo/scripts/package.sh" "$binary" "$repo/extension" "$work/v1"
sh "$repo/scripts/package.sh" "$work/next/build/bwork" "$work/next/extension" "$work/v2"
publish() { rm -rf "$work/release"; cp -R "$work/$1" "$work/release"; }

publish v1
size=$(wc -c < "$work/release/install.sh")
for cut in 40 $((size / 3)) $((size / 2)) $((size - 8)); do
    head -c "$cut" "$work/release/install.sh" | run /bin/sh > "$work/out" 2>&1 || true
    [ -z "$(snapshot)" ] || fail "a script cut at $cut bytes changed HOME"
done
empty "a cut-off install.sh does nothing"

refused run env PATH="$work/root-shim:/usr/bin:/bin" /bin/sh "$work/release/install.sh"
said "do not run this as root"
empty "root is refused"

printf 'x' >> "$work/release/bwork-macos-arm64.tar.gz"
refused run /bin/sh "$work/release/install.sh"
said "checksum mismatch"
empty "a wrong checksum changes nothing"

publish v1
head -c 100000 "$work/v1/bwork-macos-arm64.tar.gz" > "$work/release/bwork-macos-arm64.tar.gz"
refused run /bin/sh "$work/release/install.sh"
said "checksum mismatch"
empty "a cut-off download changes nothing"

publish v1
install --dry-run || fail "dry run"
empty "a dry run changes nothing"

install --no-register || fail "install --no-register"
said "claude mcp add --scope user bwork -- $stable mcp --browser real"
[ ! -f "$agent" ] || fail "--no-register registered anyway"
ok "--no-register prints the command and registers nothing"

install || fail "install"
said "running: claude mcp add --scope user bwork -- $stable mcp --browser real"
said "Load unpacked"
[ "$(run "$home/.local/bin/bwork" --version | sed -n 1p)" = "bwork $version" ] || fail "linked bwork"
grep -qF "\"path\":\"$stable\"" "$manifest" || fail "manifest path"
known=$(sed -n 's/^pub const STORE_ID: str = "\(.*\)"$/\1/p' "$repo/src/bridge.blood")
if [ -z "$known" ]; then
    grep -qF '"allowed_origins":["chrome-extension://jajjpklmcabeffnboiefoloohcfflmbp/"]' "$manifest" || fail "without a store id only the unpacked copy is let in"
fi
[ "$(sed -n 1p "$agent")" = "$stable" ] || fail "registration path"
[ -f "$root/extension/manifest.json" ] || fail "extension"
ok "install puts the binary, extension, manifest and registration in place"
snapshot > "$work/once"

install || fail "second install"
said "already starts bwork"
snapshot > "$work/twice"
diff "$work/once" "$work/twice" > "$work/out" || fail "a second run changed the files"
ok "a second run changes nothing"

run "$stable" bridge install > "$work/out" 2>&1 || fail "bridge install from the installed copy"
refused run "$binary" bridge install
said "not this copy"
grep -qF "\"path\":\"$stable\"" "$manifest" || fail "a source build replaced the manifest"
refused run "$binary" bridge uninstall
ok "a source build does not silently take the manifest over"

touch "$work/browser"
while [ -e "$work/browser" ]; do
    if [ -f "$work/answer" ]; then cat "$work/answer"; rm "$work/answer"; fi
    sleep 0.2
done | env -i HOME="$home" "$stable" chrome-extension://check/ > "$work/host.out" 2>&1 &
host=$!
for _ in 1 2 3 4 5 6 7 8 9 10; do [ -S "$home/.cache/bwork/bridge.sock" ] && break; sleep 0.3; done
[ -S "$home/.cache/bwork/bridge.sock" ] || fail "the bridge host did not start"

frame() {
    { printf "\\$(printf '%03o' ${#1})\\000\\000\\000"; printf '%s' "$1"; } > "$work/answer.new"
    mv "$work/answer.new" "$work/answer"
}
refused run "$stable" bridge tabs_list
said "the Chrome extension is too old for this bwork"
if grep -qaF '"tool"' "$work/host.out"; then fail "a call reached an extension that gave no protocol number"; fi
ok "an extension that gives no protocol number is refused"

protocol=$(sed -n 's/^const PROTOCOL = \([0-9]*\);$/\1/p' "$repo/extension/background.js")
frame "{\"bridge\":\"me\",\"profile\":\"p\",\"protocol\":$protocol}"
for _ in 1 2 3 4 5 6 7 8 9 10; do [ ! -e "$work/answer" ] && break; sleep 0.2; done
run "$stable" bridge tabs_list > "$work/out" 2>&1 &
call=$!
id=""
for _ in 1 2 3 4 5 6 7 8 9 10; do
    id=$(sed -n 's/.*{"id":\([0-9]*\),"tool".*/\1/p' "$work/host.out" | tail -1)
    [ -z "$id" ] || break
    sleep 0.3
done
[ -n "$id" ] || fail "the call did not reach the browser side"
frame "{\"id\":$id,\"result\":\"no tabs\"}"
wait "$call" || fail "bridge tabs_list"
said "no tabs"
grep -qaF "\"protocol\":$protocol" "$work/host.out" || fail "the host did not say its protocol"
ok "an extension with the same protocol number is passed the call"

publish v2
printf 'x' >> "$work/release/bwork-macos-arm64.tar.gz"
refused run /bin/sh "$work/release/install.sh"
[ "$(run "$stable" --version | sed -n 1p)" = "bwork $version" ] || fail "a failed update broke the installed version"
ok "a failed update leaves the previous version working"

publish v2
install || fail "update"
[ "$(run "$stable" --version | sed -n 1p)" = "bwork $next" ] || fail "update version"
said "Updated from $version to $next."
grep -qF "\"version\": \"$next\"" "$root/extension/manifest.json" || fail "extension was not updated"
grep -qF "\"path\":\"$stable\"" "$manifest" || fail "manifest path after update"
grep -qF "\"allowed_origins\":[\"chrome-extension://jajjpklmcabeffnboiefoloohcfflmbp/\",\"chrome-extension://$store/\"]" "$manifest" || fail "an update did not let the store copy in"
said "https://chromewebstore.google.com/detail/$store"
kill -0 "$host" 2>/dev/null || fail "the running bridge died during the update"
ok "an update over a running bridge keeps it alive and says to reload"
rm "$work/browser"
for _ in 1 2 3 4 5 6 7 8 9 10; do kill -0 "$host" 2>/dev/null || break; sleep 0.3; done
! kill -0 "$host" 2>/dev/null || fail "the bridge host did not exit when the browser closed"
host=""

echo "// edited by hand" >> "$root/extension/popup.js"
echo mine > "$root/extension/notes.txt"
run "$stable" setup > "$work/out" 2>&1 || fail "setup again after an edit"
run "$stable" uninstall --dry-run > "$work/out" 2>&1 || fail "uninstall --dry-run"
[ -f "$manifest" ] || fail "dry uninstall removed something"
run "$stable" uninstall > "$work/out" 2>&1 || fail "uninstall"
[ ! -e "$manifest" ] || fail "uninstall kept the manifest that lets both copies in"
said "kept $root/extension/popup.js"
said "running: claude mcp remove bwork --scope user"
[ "$(snapshot)" = "./.local/share/bwork/extension/notes.txt
./.local/share/bwork/extension/popup.js" ] || fail "left after uninstall: $(snapshot)"
ok "uninstall keeps a file edited since and one it never wrote"
rm -rf "$home/.local"

printf '/somewhere/else/bwork\nmcp\n' > "$agent"
mkdir -p "$(dirname "$manifest")"
printf '{"path":"/somewhere/else/bwork"}\n' > "$manifest"
snapshot > "$work/before"
publish v1
install || fail "install beside another copy"
said "left claude's \"bwork\" entry alone"
said "/somewhere/else/bwork mcp"
said "which setup did not put there"
run "$stable" uninstall > "$work/out" 2>&1 || fail "uninstall beside another copy"
snapshot > "$work/after"
diff "$work/before" "$work/after" > "$work/out" || fail "another copy's entries changed"
ok "another copy's manifest and registration survive install and uninstall"
echo "ok: install, update and uninstall behave"
