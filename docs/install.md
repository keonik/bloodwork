# Install without building

**No release has been published yet**, so these commands do not work today. Until then, use the [setup commands](../README.md#set-up).

For an Apple silicon Mac with Google Chrome. Nothing else is needed: no Blood, no Node, no Command Line Tools.

**The binary is not notarized.** Apple has not checked it, and macOS will not check it when it arrives this way: `curl` does not mark its downloads for Gatekeeper. It is not signed with an Apple developer account either. **A copy downloaded with a browser is marked, and macOS blocks it** until you allow it: try to open it once, then press **Open Anyway** in **System Settings > Privacy & Security**. The commands below avoid that.

## One line

```sh
curl -fsSL https://github.com/keonik/bloodwork/releases/latest/download/install.sh | sh
```

## Download, read, then run

```sh
curl -fsSLO https://github.com/keonik/bloodwork/releases/latest/download/install.sh
less install.sh
sh install.sh
```

`sh install.sh --dry-run` says what it would change. `--no-register` leaves your agent's configuration alone and prints the command instead.

## Check where it came from

The installer compares the download with `SHA256SUMS`. That file comes from the same place as the download, so it only catches a damaged one. The real check is the build attestation, which ties a file to this repository's release workflow and the commit it built. It needs the [GitHub CLI](https://cli.github.com), signed in.

```sh
curl -fsSLO https://github.com/keonik/bloodwork/releases/latest/download/install.sh
curl -fsSLO https://github.com/keonik/bloodwork/releases/latest/download/bwork-macos-arm64.tar.gz
curl -fsSLO https://github.com/keonik/bloodwork/releases/latest/download/SHA256SUMS
gh attestation verify install.sh -R keonik/bloodwork
gh attestation verify bwork-macos-arm64.tar.gz -R keonik/bloodwork
BWORK_RELEASE_URL="file://$PWD" sh install.sh
```

The last line installs the files you just verified instead of downloading them again.

## What it changes

| Path | What |
|---|---|
| `~/.local/share/bwork/` | the binary, one folder per version, the extension and a receipt of what was written |
| `~/.local/bin/bwork` | a link to the current version |
| `~/Library/Application Support/Google/Chrome/NativeMessagingHosts/dev.bwork.bridge.json` | tells Chrome how to start `bwork` |
| Claude Code's user configuration | an MCP server named `bwork`; the exact command is shown before it runs |

It edits no shell file. `~/.local/bin` is not on a new Mac's `PATH`, so it prints the line to add; every command it prints uses the full path and works without it. An entry named `bwork` that it did not make, in the manifest or in Claude Code, is left alone and reported. So is a build from source: `bwork bridge install` refuses to take over another copy's manifest without `--replace`.

## In Chrome

Open `chrome://extensions`, turn on **Developer mode**, choose **Load unpacked**, press Cmd+Shift+G and paste `~/.local/share/bwork/extension`. Then click the icon, press **Add** for each site and **Agree and switch on**: [what that protects](real-browser.md#what-protects-you).

After an update, run the same install command again and reload the extension at `chrome://extensions`. If the two are too far apart to work together safely, every call is refused, and the popup and the answer say which one to update.

## Remove it

```sh
~/.local/share/bwork/current/bwork uninstall
```

It removes what the receipt lists, plus `~/.cache/bwork` unless another copy uses it. A file that changed since it was written is kept, and named. Remove the extension in Chrome yourself.
