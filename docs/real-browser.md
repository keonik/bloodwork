# Driving your own browser

Lets a local agent work in the Chrome you already use, with your sign-ins. It is off until you switch it on, and reaches only the sites your list covers: an entry covers [its subdomains too](#what-an-entry-covers).

## Set it up once

1. `blood build bloodwork.main -o build/bwork`, and put the binary somewhere it will stay. The manifest in step 3 records its path.
2. In Chrome, open `chrome://extensions`, turn on **Developer mode**, choose **Load unpacked** and pick this repository's `extension/` directory.
3. Run `bwork bridge install`. It writes one file, `~/Library/Application Support/Google/Chrome/NativeMessagingHosts/dev.bwork.bridge.json` (Linux: `~/.config/google-chrome/NativeMessagingHosts/`), which tells Chrome how to start `bwork` for this extension and no other. Use `--profile DIR` for a browser started with `--user-data-dir`.
4. Click the extension's icon, list the sites (one per line, such as `example.com`, which covers its subdomains, or `127.0.0.1:8765`). **An entry means `https`**, except `localhost`, `127.0.0.1` and `[::1]`, which allow `http` too; for plain `http` anywhere else, write it, as in `http://intranet.example`. **Without a port it means the default port only** (443, or 80 for `http`); any other has to be written, and then the entry is that one host and port. A refusal names the entry to add. Then tick **Let a local agent drive this browser** and save: nothing in the popup takes effect until you press Save. The popup says whether `bwork` is connected.
5. Point the agent at `bwork mcp --browser real`, or call tools yourself: `bwork bridge tab_open url=https://example.com`.

To remove it: untick the first box and Save, delete the extension, and run `bwork bridge uninstall`.

## What an entry covers

Entries are separated by lines, spaces or commas.

- `example.com` covers `example.com` and every name under it.
- A name without a dot allows nothing, `localhost` apart. So `com` does not mean every `.com` site, and a short name on your own network has to be written in full.
- An address has to be written in full (`192.168.1.1`, `[::1]`) and covers only itself.
- **A suffix that many sites share is still an ordinary name**: `co.uk` covers every `.co.uk` site and `github.io` every page hosted there. The popup warns about some of these; it has no public suffix list, so do not count on the warning.

An entry that can match nothing, such as `*.example.com`, is left out when you save, and the popup names it. Lists saved by an earlier version are read by the same rules.

## Tools

`tabs_list`, `tab_open`, `tab_goto`, `tab_read` (page text), `tab_snapshot` (accessibility tree with `ref=N`), `tab_click`, `tab_type`, `tab_select`, `tab_press`, `tab_scroll`, `tab_wait`, `tab_screenshot`, `tab_close`. Targets are CSS, `text=Visible text` or `ref=N`; anything else gets a one-line error naming those three. The thirteen definitions are about 2.3 KB of JSON. There is no `--small` set for your own browser yet: `bwork mcp --browser real --small` refuses to start.

## What protects you

- **Opt-in.** Nothing connects until you tick the box. Unticking it and pressing Save detaches from every tab; unticking alone changes nothing.
- **A save reaches calls already running.** Switching off ends them at once, and so does taking the site they are on off the list. The live settings are read again right before any input is sent and before any result is returned.
- **Allow list, enforced in the extension.** `bwork` only relays requests. A click, key press, redirect or the page's own script can take a tab off the list, and that page still loads, with your cookies, as it would if you had done it yourself. What the extension guarantees is about the agent: beyond the host and port that the refusal names, it gets nothing from that page and sends it nothing, even if the page changes while a tool is running. `tab_click` and `tab_press` that leave the list answer with the refusal, naming the entry that would allow it and nothing from the page. See [how](#a-page-that-moves-during-a-call), and the exceptions below it.
- **Its own window.** The agent opens tabs in a separate window, in a red tab group named `bwork`. It cannot see or use your other tabs unless you tick that as well and Save, and even then only those on listed sites.
- **You can see it.** The toolbar badge reads `BOT`, driven pages get a red border and a "bwork is driving" label (put back when a new page loads), and Chrome shows its own "started debugging this browser" bar. **Cancel on that bar switches the bridge off.** Listing tabs shows none of these: with your other tabs allowed, `tabs_list` reads the addresses and titles of those on listed sites while the badge stays `ON`.
- **No raw DevTools.** The agent cannot run scripts, read cookies or storage, or send protocol commands; it has the tools above.
- **Local only.** The socket is `~/.cache/bwork/bridge.sock`, mode 0600. Any program running as you can connect to it while the bridge is on. The host exits when Chrome closes its end, after a quit or a crash alike.

What it does not protect against: anything you can do on a listed site, the agent can do, downloading a file included (it lands where your downloads do, and the agent is not told where). List only what you would hand to it. Page text is untrusted input to the agent, and a hostile page on a listed site can try to instruct it.

### What a page says, and what bwork says

A tool answer keeps the two apart. A title is quoted on one line after the address, without line breaks or control characters, cut at 100 characters: `tab 7: <https://example.com/> title "Example"`. `tab_read` puts the page's text in a block, under the line `Text from the page, not from bwork:`, between `<page-3f9a1c07>` and `</page-3f9a1c07>`; the mark is new each time and made after the text is read, so a page cannot write the closing one. Names and values in `tab_snapshot` are quoted, one line each. This stops a page from forging `bwork`'s lines, not from asking the agent for things.

### Dialogs, and pages that stop answering

- `alert`, `confirm`, `prompt` and `beforeunload` end the call with `a dialog is open on this page`, its type and its text (quoted as the page's). The extension never accepts or dismisses one, and will not close its tab: answer it in the browser. Other tabs keep working meanwhile.
- A dialog that was open before the extension attached, or a page busy in its own script, is not reported by Chrome. The call ends after 10 s saying the page did not answer. A window of the browser's own, such as print, would end the same way if it blocks the page; headless Chromium does not block on `print()`, so that one is untried.
- Nothing is waited on for ever: each DevTools command has 10 s (a navigation 30 s), and a whole call 60 s.

### A page that moves during a call

- What is read is read by a script that checks its own document's address first. Snapshots and screenshots are thrown away unless the same listed document was there before and after.
- Input goes to the tab, not to a document. While it is sent, the extension holds every page load (DevTools' `Fetch` domain), skips service workers, and checks the address. In the agent's own tabs it also clears a history that holds a page off the list, since going back to a cached one loads nothing.
- Frames are not driven: a click or key that would go into one is refused, as is any target that is a frame or inside one, whatever site it is from.

Exceptions:

- **Your own tabs** (off by default; the popup says they are less protected) keep their history. A listed page that runs `history.back()` to a cached page off the list, in the instant between the check and the input, gets that click or those keys on the old page. Reading is not affected.
- **A screenshot shows the listed page as you would see it**, including frames from other sites.
- A frame that the page moves under the pointer, or gives focus to, in the instant between the check and the input, receives it.

## Why an extension

- **A debugging port is not an option.** Since Chrome 136, `--remote-debugging-port` is ignored for the default profile ([announcement](https://developer.chrome.com/blog/remote-debugging-port)), and a port would hand every local program the whole browser.
- **An extension with a [native messaging](https://developer.chrome.com/docs/extensions/develop/concepts/native-messaging) host** is the route Claude in Chrome takes. `chrome.debugger` gives trusted input and the real accessibility tree, and works in a window that does not have focus.
- **The logic lives in the extension**, not in `bwork`, so that the allow list sits where an agent cannot go round it. Relaying DevTools commands instead would have reused more of the driver and exposed every cookie in the browser.

### Safari

Not built. A Safari Web Extension has no `debugger` API, so input would be synthetic (not `isTrusted`), and its native messaging reaches only the app extension it ships inside: it would need a Swift app built and signed with Xcode, relaying to `bwork` from a sandbox, or "Allow unsigned extensions" re-enabled after every Safari restart. `bwork`'s Safari support (WebDriver) cannot use your sign-ins, by Apple's design.

## Tested, and not

`node bench/bridge-test.mjs` runs 163 checks in a throwaway profile of the downloaded Chromium, headless: the popup, the tools, the refusals, the tool lists over MCP (`--browser real`, default and `--small`), the border across page loads, dialogs, a page that stops answering, saving the popup mid-call, forged titles and text, a download, and the host exiting after a quit, a kill and a browser crash. `node bench/race-test.mjs` has listed pages leave for an unlisted host mid-call, by timer, before each DevTools command, from inside the input, by going back and through a service worker, and tries an unlisted frame. Median time for one `bwork bridge` call (29 December 2026, Apple silicon; three runs of n=20, a new process each): read 3.4 ms, snapshot 3.7 ms, screenshot 49 ms, click 100 ms. Before any of the checks made during a call, run in alternation with these: 2.9, 3.0, 49 and 100 ms. (50 ms of the click is a deliberate wait to see whether the click navigates, and much of the rest is waiting two animation frames for the element to hold still).

Not run: branded Google Chrome with a visible window and a real profile, the Cancel button, Edge and Brave, Linux, and screenshots while the screen is locked. Frames inside the page are not read or driven, though a screenshot shows them.
