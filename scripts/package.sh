#!/bin/sh
set -eu
repo=$(cd "$(dirname "$0")/.." && pwd)
binary=$1
extension=$2
out=$3
stage=$(mktemp -d /tmp/bwork-package.XXXXXX)
trap 'rm -rf "$stage"' EXIT
cp "$binary" "$stage/bwork"
codesign --force --options runtime --sign "${BWORK_SIGN_IDENTITY:--}" "$stage/bwork"
mkdir "$stage/extension"
cp "$extension"/* "$stage/extension/"
mkdir -p "$out"
COPYFILE_DISABLE=1 tar --no-xattrs --no-mac-metadata --uid 0 --gid 0 --numeric-owner -czf "$out/bwork-macos-arm64.tar.gz" -C "$stage" bwork extension
cp "$repo/scripts/install.sh" "$out/install.sh"
(cd "$out" && shasum -a 256 bwork-macos-arm64.tar.gz install.sh > SHA256SUMS)
