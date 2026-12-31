#!/bin/sh
set -eu

main() {
    die() { echo "bwork install: $1" >&2; exit 1; }
    dry=0
    for arg in "$@"; do
        case $arg in
            --dry-run) dry=1 ;;
            --no-register) ;;
            *) die "unknown option $arg (--dry-run, --no-register)" ;;
        esac
    done
    [ "$(id -u)" != 0 ] || die "do not run this as root or with sudo; it only writes to your home folder"
    [ "$(uname -s) $(uname -m)" = "Darwin arm64" ] || die "only Apple silicon Macs are supported"
    [ -n "${HOME:-}" ] || die "HOME is not set"
    from=${BWORK_RELEASE_URL:-https://github.com/keonik/bloodwork/releases/latest/download}
    root=$HOME/.local/share/bwork
    link=$HOME/.local/bin/bwork
    archive=bwork-macos-arm64.tar.gz
    if [ -e "$link" ] || [ -L "$link" ]; then
        [ "$(readlink "$link")" = "$root/current/bwork" ] || die "$link exists and this installer did not make it; move it away first"
    fi

    work=$(mktemp -d "${TMPDIR:-/tmp}/bwork-install.XXXXXX")
    trap 'rm -rf "$work"' EXIT
    echo "downloading $from/$archive"
    for file in "$archive" SHA256SUMS; do
        curl -fsSL --proto '=https,file' -o "$work/$file" "$from/$file" || die "could not download $from/$file"
    done
    want=$(awk -v name="$archive" '$2 == name { print $1 }' "$work/SHA256SUMS")
    got=$(shasum -a 256 "$work/$archive" | awk '{ print $1 }')
    [ -n "$want" ] && [ "$want" = "$got" ] || die "checksum mismatch for $archive: expected '$want', got '$got'. Nothing was changed."
    mkdir "$work/unpacked"
    tar -xzf "$work/$archive" -C "$work/unpacked" || die "cannot unpack $archive"
    said=$("$work/unpacked/bwork" --version) || die "the downloaded bwork does not run. Nothing was changed."
    version=$(printf '%s\n' "$said" | sed -n '1s/^bwork //p')
    case $version in
        "" | *[!0-9A-Za-z.-]*) die "unexpected version '$said'" ;;
    esac
    dir=$root/versions/$version-$(printf '%.12s' "$got")

    if [ "$dry" = 1 ]; then
        echo "dry run: would unpack bwork $version into $dir"
        echo "dry run: would point $root/current at it, copy its extension to $root/extension and link $link"
        echo "dry run: would then run: $root/current/bwork setup"
        return 0
    fi

    mkdir -p "$root/versions" "$HOME/.local/bin"
    if ! diff -rq "$work/unpacked" "$dir" >/dev/null 2>&1; then
        rm -rf "$dir.new" "$dir.old"
        cp -R "$work/unpacked" "$dir.new"
        [ ! -e "$dir" ] || mv "$dir" "$dir.old"
        mv "$dir.new" "$dir"
        rm -rf "$dir.old"
        echo "unpacked $dir"
    fi
    rm -rf "$root/extension.new" "$root/extension.old"
    cp -R "$dir/extension" "$root/extension.new"
    [ ! -e "$root/extension" ] || mv "$root/extension" "$root/extension.old"
    mv "$root/extension.new" "$root/extension"
    rm -rf "$root/extension.old"
    echo "copied the extension to $root/extension"
    rm -f "$root/current.new"
    ln -s "$dir" "$root/current.new"
    mv -fh "$root/current.new" "$root/current"
    echo "pointed $root/current at $dir"
    if [ ! -L "$link" ]; then
        ln -s "$root/current/bwork" "$link"
        echo "linked $link"
    fi
    "$root/current/bwork" setup "$@" </dev/null
}

{ main "$@"; }
