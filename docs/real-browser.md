# Driving your own browser

Lets a local agent work in the Chrome you already use, with your sign-ins. It is off until you switch it on, and reaches only the sites you list.

## Set it up once

1. `blood build bloodwork.main -o build/bwork`, and put the binary somewhere it will stay. The manifest in step 3 records its path.
2. In Chrome, open `chrome://extensions`, turn on **Developer mode**, choose **Load unpacked** and pick this repository's `extension/` directory.
3. Run `bwork bridge install`. It writes one file, `~/Library/Application Support/Google/Chrome/NativeMessagingHosts/dev.bwork.bridge.json` (Linux: `~/.config/google-chrome/NativeMessagingHosts/`), which tells Chrome how to start `bwork` for this extension and no other. Use `--profile DIR` for a browser started with `--user-data-dir`.
4. Click the extension's icon, list the sites (one per line, such as `example.com`, which covers its subdomains, or `127.0.0.1:8765`), tick **Let a local agent drive this browser** and save. The popup says whether `bwork` is connected.
5. Point the agent at `bwork mcp --browser real`, or call tools yourself: `bwork bridge tab_open url=https://example.com`.

To remove it: switch it off, delete the extension, and run `bwork bridge uninstall`.

## Tools

`tabs_list`, `tab_open`, `tab_goto`, `tab_read` (page text), `tab_snapshot` (accessibility tree with `ref=N`), `tab_click`, `tab_type`, `tab_select`, `tab_press`, `tab_scroll`, `tab_wait`, `tab_screenshot`, `tab_close`. Targets are CSS, `text=Visible text` or `ref=N`; anything else gets a one-line error naming those three. The thirteen definitions are about 2.3 KB of JSON.

## What protects you

- **Opt-in.** Nothing connects until you tick the box. Unticking it detaches from every tab.
- **Allow list, enforced in the extension.** `bwork` only relays requests. The extension checks the tab's address before every tool. A click, key press or redirect that leaves the list still loads the page, with your cookies, as it would if you had done it yourself, but the agent cannot read or use it: `tab_click` and `tab_press` answer with the refusal, naming the host and nothing from the page.
- **Its own window.** The agent opens tabs in a separate window, in a red tab group named `bwork`. It cannot see or use your other tabs unless you tick that as well, and even then only those on listed sites.
- **You can see it.** The toolbar badge reads `BOT`, driven pages get a red border and a "bwork is driving" label (put back when a new page loads), and Chrome shows its own "started debugging this browser" bar. **Cancel on that bar switches the bridge off.**
- **No raw DevTools.** The agent cannot run scripts, read cookies or storage, or send protocol commands; it has the tools above.
- **Local only.** The socket is `~/.cache/bwork/bridge.sock`, mode 0600. Any program running as you can connect to it while the bridge is on. The host exits when Chrome closes its end, after a quit or a crash alike.

What it does not protect against: anything you can do on a listed site, the agent can do. List only what you would hand to it. Page text is untrusted input to the agent, and a hostile page on a listed site can try to instruct it.

## Why an extension

- **A debugging port is not an option.** Since Chrome 136, `--remote-debugging-port` is ignored for the default profile ([announcement](https://developer.chrome.com/blog/remote-debugging-port)), and a port would hand every local program the whole browser.
- **An extension with a [native messaging](https://developer.chrome.com/docs/extensions/develop/concepts/native-messaging) host** is the route Claude in Chrome takes. `chrome.debugger` gives trusted input and the real accessibility tree, and works in a window that does not have focus.
- **The logic lives in the extension**, not in `bwork`, so that the allow list sits where an agent cannot go round it. Relaying DevTools commands instead would have reused more of the driver and exposed every cookie in the browser.

### Safari

Not built. A Safari Web Extension has no `debugger` API, so input would be synthetic (not `isTrusted`), and its native messaging reaches only the app extension it ships inside: it would need a Swift app built and signed with Xcode, relaying to `bwork` from a sandbox, or "Allow unsigned extensions" re-enabled after every Safari restart. `bwork`'s Safari support (WebDriver) cannot use your sign-ins, by Apple's design.

## Tested, and not

`node bench/bridge-test.mjs` runs 50 checks in a throwaway profile of the downloaded Chromium, headless: the popup, the tools, the refusals, the tool lists over MCP (`--browser real`, default and `--small`), the border across page loads, and the host exiting after a quit and after a kill. Median time for one `bwork bridge` call (n=20, a new process each): read 2.1 ms, snapshot 3.2 ms, screenshot 44 ms, click 100 ms (50 ms of that is a deliberate wait to see whether the click navigates, and much of the rest is waiting two animation frames for the element to hold still).

Not run: branded Google Chrome with a visible window and a real profile, the Cancel button, Edge and Brave, Linux, and screenshots while the screen is locked. Frames inside the page are not read or driven.
