#!/bin/sh
set -eu
repo=$(cd "$(dirname "$0")/.." && pwd)
commit=$(git -C "$repo" rev-parse "${1:-HEAD}^{commit}")
work=$(mktemp -d /tmp/bwork-setup.XXXXXX)
trap 'chmod -R u+w "$work"; rm -rf "$work"' EXIT
mkdir -p "$work/home/Library" "$work/tmp" "$work/shim" "$work/start"

block() {
  awk -v heading="$2" '
    /^##+ / { inside = ($0 == heading) }
    inside && !open && /^ *```sh$/ { open = 1; indent = index($0, "`") - 1; next }
    open && /^ *```$/ { found = 1; exit }
    open { print substr($0, indent + 1) }
    END { if (!found) exit 1 }
  ' "$1" || { echo "no sh block under '$2' in $1" >&2; exit 1; }
}
block "$repo/README.md" "### Build from source" > "$work/setup.zsh"
block "$repo/docs/real-browser.md" "### From a source build" >> "$work/setup.zsh"

documented=$(sed -n 's/.*--version \([0-9][0-9.]*\)$/\1/p' "$work/setup.zsh")
pinned=$(sed -n 's/^ *toolchain: "\(.*\)"$/\1/p' "$repo/package.blood")
[ "$documented" = "$pinned" ] || { echo "README installs Blood '$documented', package.blood pins '$pinned'" >&2; exit 1; }

git init -q --bare "$work/origin.git"
git -C "$repo" push -q "$work/origin.git" "$commit:refs/heads/main"
git -C "$work/origin.git" symbolic-ref HEAD refs/heads/main
printf '[url "file://%s"]\n\tinsteadOf = https://github.com/keonik/bloodwork.git\n' "$work/origin.git" > "$work/home/.gitconfig"

printf '#!/bin/sh\necho "ld: library '\''System'\'' not found (the clang first on PATH is broken on purpose)" >&2\nexit 1\n' > "$work/shim/clang"
chmod +x "$work/shim/clang"

cd "$work/start"
env -i HOME="$work/home" TMPDIR="$work/tmp" PATH="$work/shim:/usr/bin:/bin:/usr/sbin:/sbin" /bin/zsh -f -e -x "$work/setup.zsh"
test -x bloodwork/build/bwork
test -f "$work/home/Library/Application Support/Google/Chrome/NativeMessagingHosts/dev.bwork.bridge.json"
echo "ok: the documented setup works from clean at $commit"
