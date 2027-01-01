# Driving your own browser

Lets a local agent work in the Chrome you already use, with your sign-ins. It is off until you switch it on, and reaches only the sites your list covers: an entry covers [its subdomains too](#what-an-entry-covers).

## Set it up once

1. Run the [installer](install.md), or [build from source](#from-a-source-build):

   ```sh
   curl -fsSL https://github.com/keonik/bloodwork/releases/latest/download/install.sh | sh
   ```

   It tells Chrome how to start `bwork`, and adds `bwork` to Claude Code if `claude` is on your `PATH`.
2. In Chrome, open `chrome://extensions`, turn on **Developer mode**, choose **Load unpacked**, press Cmd+Shift+G and paste `~/.local/share/bwork/extension`.
3. Click the extension's icon, list the sites under **Sites it may open** (one at a time, or several with spaces between, such as `example.com`, which covers its subdomains, or `127.0.0.1:8765`). **An entry means `https`**, except `localhost`, `127.0.0.1` and `[::1]`, which allow `http` too; for plain `http` anywhere else, write it, as in `http://intranet.example`. **Without a port it means the default port only** (443, or 80 for `http`); any other has to be written, and then the entry is that one host and port. A refusal names the entry to add. Press **Add** (or Enter) for each, then **Agree and switch on** at the top of the popup. The popup first says where page content goes; it asks once, and removing the extension forgets the answer. A bridge that is on when Chrome quits is on again when Chrome starts. There is no Save button: each press is written at once, and the top of the popup shows what is stored, including whether `bwork` is connected. Text still in the box is kept if the popup closes, marked as not in effect. Anything that widens access to many sites at once, or to your own tabs, asks a second time; removing, closing and switching off do not.
4. Restart Claude Code if it was running. For any other agent, use the command or configuration the installer printed: it starts `~/.local/share/bwork/current/bwork mcp --browser real`, written as a full path. To call a tool yourself: `~/.local/bin/bwork bridge tab_open url=https://example.com`.

**One browser, profile or copy of the extension drives at a time:** the first to connect keeps the bridge, and another says so in its popup and stays out, even after the first closes, until you press **Try here again** or switch it off and on. After such a change the agent has to `tab_open` before it can touch any tab.

**A second profile in the same Chrome** needs only the extension, with its own list. A Chrome started with `--user-data-dir=DIR` also needs `~/.local/share/bwork/current/bwork bridge install --profile DIR`; `bridge uninstall --profile DIR` undoes it.

To remove it: press **Switch off**, delete the extension, and run `~/.local/share/bwork/current/bwork uninstall`.

### From a source build

1. Build `build/bwork` with the [source build commands](../README.md#build-from-source). Keep the clone where it is: the manifest in the next step records the binary's path.
2. In the clone, run:

   ```sh
   build/bwork bridge install
   ```

   It writes one file, `~/Library/Application Support/Google/Chrome/NativeMessagingHosts/dev.bwork.bridge.json` (Linux: `~/.config/google-chrome/NativeMessagingHosts/`), which tells Chrome how to start `bwork` for this extension and no other. If another copy of `bwork` wrote the file, the command says which one and stops; `--replace` takes it over.
3. Carry on from step 2 above, but load the clone's `extension/` directory and give the agent the full path of `build/bwork`, followed by `mcp --browser real`.

To remove it: press **Switch off**, delete the extension, and run `build/bwork bridge uninstall`.

### Versions

The extension and `bwork` each carry a protocol number. When one is too old to know a rule the other relies on, every call is refused and the popup and the answer say which one to update. Other version differences are fine. `bwork --version` names the extension build it was made with; the popup shows its own at the bottom.

## What an entry covers

Entries are separated by lines, spaces or commas.

- `example.com` covers `example.com` and every name under it.
- A name without a dot allows nothing, `localhost` apart. So `com` does not mean every `.com` site, and a short name on your own network has to be written in full.
- An address has to be written in full (`192.168.1.1`, `[::1]`) and covers only itself.
- **A suffix that many sites share is still an ordinary name**: `co.uk` covers every `.co.uk` site and `github.io` every page hosted there. The popup warns about some of these; it has no public suffix list, so do not count on the warning.

An entry that can match nothing, such as `*.example.com`, is not added, and the popup names it with the reason. Lists saved by an earlier version are read by the same rules.

## Tools

`tabs_list`, `tab_open`, `tab_goto`, `tab_read` (page text), `tab_snapshot` (accessibility tree with `ref=N`), `tab_click`, `tab_type`, `tab_select`, `tab_press`, `tab_scroll`, `tab_wait`, `tab_screenshot`, `tab_upload`, `tab_steps`, `tab_close`. Targets are CSS, `text=Visible text` or `ref=N`; anything else gets a one-line error naming those three. An argument a tool does not take is refused by name before anything is done, in a step of `tab_steps` too, and so is a call without `tab`: it never means the tab in front. The fifteen definitions are about 3.0 KB of JSON. `tabs_list` begins with one line from the extension giving its build id, whether your own tabs are open to the agent and the sites listed.

## Small models

`bwork mcp --browser real --small` serves [six tools](agent-eval.md) instead: `look`, `goto`, `click`, `fill`, `select`, `press`. The page is short lines, one per control or table row, with refs such as `e3`, and every action answers with the page it left. The first `goto` opens a tab in the agent's window and later calls act on it; if you close it or take it over, the next `goto` opens another. It never acts on your own tabs, whatever the popup says.

The same switch, list, holds and frame rules apply, and the page after an action is read under the same checks as `tab_read`: a page that may not be read shows nothing. It is marked as the page's own text like any other. An answer holds at most 4,000 characters of the page. What is cut off can still be clicked, filled or chosen by giving `text=Label` as the ref, as the cut line says; there is no tool to read it. For `fill` and `select`, the text can be the field's label. When several elements match the text, nothing is done: the answer gives how many matched and a ref for each of the first 5, with a few words of the text before it. There is no upload, screenshot or several-steps tool in this set.

## Several steps in one call

`tab_steps tab=N steps=[...]` runs up to 20 actions in one tab, in order:

```json
[{"do":"type","target":"#email","text":"ada@example.com"},
 {"do":"click","target":"text=Next"},
 {"do":"wait","target":"#plan"},
 {"do":"select","target":"#plan","value":"pro"}]
```

`do` is `click`, `type`, `select`, `press`, `scroll`, `wait` or `goto`, with the arguments of the tool of that name. Each step is that tool, with the same checks, on whatever page the tab is on by then. The first that fails ends the call: the answer says which step it was and how many were done before it, and nothing after it runs. A step that is not one of these is refused before any is run. The whole call has the 60 s of any call. The answer to a finished run is the page's address and title, so take a snapshot after it if you need to see the page.

## Sending files

`tab_upload tab=N target=#resume file=cv.pdf` gives a file input a file from one folder that you pick. It is off until you pick one, and nothing but the popup can pick it.

1. Make a folder that is only for uploads, such as `~/Uploads`, and copy into it what you are willing to send. A separate folder is the point: do not pick `Documents`, `Desktop` or `Downloads`.
2. In the popup, under **Files it may send**, press **Choose…**, type the folder's whole path, press **Check**, read the folder it resolved to and confirm. **Turn off** takes one press.

**Treat everything in the folder as sendable, by the agent, to any listed site, including when a hostile page asks.** The site gets the file's bytes and its name. The popup lists the last five files sent, with the site and the time; that list stays in the browser. A file is listed before the page gets it, and if it cannot be listed it is not given. When the call ends without knowing whether the page got it, the entry and the tool's answer say it may have been given.

**Not protected:** an agent with a shell can copy any file it can read into the folder, or edit Chrome's profile; one that can drive your screen can use the popup.

What is held to:

- Only the agent's own tabs, and only on a listed site. The tab, its site and the target are checked before any file is opened.
- The name is a path inside the folder. No `..`, no absolute path, nothing hidden, no links of either kind, no file with a second hard link, only ordinary files. A name that breaks one of these is answered exactly like a file that is not there, and there is no tool that lists the folder. A file over 100 MB is refused as too large.
- The folder has to be inside your home folder or on another disk under `/Volumes`, and may not be hidden, be in `Library`, or be, hold or sit inside a browser profile, the extension or `bwork`. A folder replaced by another at the same path has to be picked again. A folder too large to check is refused.
- The bytes go from `bwork` to the extension and into the page. A program talking to the socket cannot choose the folder or ask for them.
- The input has to be a file input that is not disabled and whose `accept` allows the file, or a control that opens a file chooser in the page. A frame is refused. While it clicks such a control the extension holds back the file dialog, and gives it back however the call ends.
- One upload at a time, and a call ends after 120 s. Turning the folder off, changing it, switching the bridge off or the page leaving stops an upload, and the page gets nothing.

The page receives `input` and `change` events made by script, not by your hand (`isTrusted` is false), and some sites may ignore them. This is tested on local pages only; no claim is made about any real site.

## What protects you

- **Opt-in.** Nothing connects until you have agreed to what the popup says about page content and switched it on; the extension's worker holds to that, not only the popup. **Switch off** detaches from every tab at once and hands the agent's tabs to you. If a change cannot be stored, the popup says NOT saved and goes on showing what is stored.
- **A change reaches calls already running.** Switching off ends them at once, and so does taking the site they are on off the list. The live settings are read again right before any input is sent and before any result is returned.
- **Allow list, enforced in the extension.** Chrome gives the extension access to [every site](#what-an-agents-tab-is-held-to); your list is the limit, not Chrome. `bwork` only relays requests. The extension gets nothing from a page that is off the list and sends it nothing, even if a page changes while a tool is running.
- **The agent's page cannot move to a site off the list.** See [what that does and does not cover](#what-an-agents-tab-is-held-to). Your own tabs, when you open them to the agent, are not held: there a click or a page's own script can leave the list and that page loads, with your cookies; the agent is refused.
- **Its own window.** The agent opens tabs in a separate window, in a red tab group named `bwork`. It cannot see or use your other tabs unless you open your own tabs to it and confirm, and even then only those on listed sites. While they are open the dot on the toolbar icon is orange.
- **You can see it.** The toolbar icon has no dot when the bridge is off, a green ring when it is on, a green dot while a tab is driven and an orange dot while your own tabs are open to the agent; a red `!` means it is on but not working, and the popup says why. Driven pages get a red border and a "bwork is driving" label (put back when a new page loads), and Chrome shows its own "started debugging this browser" bar. **Cancel on that bar does the same as Switch off.** Listing tabs shows none of these: with your other tabs allowed, `tabs_list` reads the addresses and titles of those on listed sites while the dot stays as it is.
- **No raw DevTools.** The agent cannot run scripts, read cookies or storage, or send protocol commands; it has the tools above. It reads no file of yours: `tab_upload` sends one from [the folder you picked](#sending-files) to a page and tells the agent its name and size.
- **Local only.** The socket is `~/.cache/bwork/bridge.sock`, mode 0600. Any program running as you can connect to it while the bridge is on. The host exits when Chrome closes its end, after a quit or a crash alike.

What it does not protect against: anything you can do on a listed site, the agent can do, downloading a file included (it lands where your downloads do, and the agent is not told where). List only what you would hand to it. Page text is untrusted input to the agent, and a hostile page on a listed site can try to instruct it.

### What a page says, and what bwork says

A tool answer keeps the two apart. A title is quoted on one line after the address, without line breaks or control characters, cut at 100 characters: `tab 7: <https://example.com/> title "Example"`. `tab_read` puts the page's text in a block, under the line `Text from the page, not from bwork:`, between `<page-3f9a1c07>` and `</page-3f9a1c07>`; the mark is new each time and made after the text is read, so a page cannot write the closing one. Names and values in `tab_snapshot` are quoted, one line each. This stops a page from forging `bwork`'s lines, not from asking the agent for things.

### Dialogs, and pages that stop answering

- `alert`, `confirm`, `prompt` and `beforeunload` end the call with `a dialog is open on this page`, its type and its text (quoted as the page's). The extension never accepts or dismisses one, and will not close its tab: answer it in the browser. Other tabs keep working meanwhile.
- A dialog that was open before the extension attached, or a page busy in its own script, is not reported by Chrome. The call ends after 10 s saying the page did not answer. A window of the browser's own, such as print, ends the same way where it blocks the page: in a visible window it does, headless it does not.
- Nothing is waited on for ever: each DevTools command has 10 s (a navigation 30 s), and a whole call 60 s.

### A page that moves during a call

- What is read is read by a script that checks its own document's address first. Snapshots and screenshots are thrown away unless the same listed document was there before and after.
- Input goes to the tab, not to a document. While it is sent, the extension holds every page load (DevTools' `Fetch` domain), skips service workers, and checks the address. In the agent's own tabs, every page load is checked for as long as the tab is the agent's, service workers are skipped throughout, and a history that holds a page off the list is cleared, since going back to a cached one loads nothing.
- Frames are not driven: a click or key that would go into one is refused, as is any target that is a frame or inside one, whatever site it is from.

Exceptions:

- **Your own tabs** (off by default; the popup says they are less protected) keep their history. A listed page that runs `history.back()` to a cached page off the list, in the instant between the check and the input, gets that click or those keys on the old page. Reading is not affected.
- **A screenshot shows the listed page as you would see it**, including frames from other sites.
- A frame that the page moves under the pointer, or gives focus to, in the instant between the check and the input, receives it.

## What an agent's tab is held to

In a tab the agent opened, **the agent's page cannot move to a site off the list**: a link, a form post, a script, a refresh or any hop of a redirect is stopped before the request leaves, and the tool's answer names the address. The same goes for an address you type into that tab, and the popup says why.

That is the whole claim. It is not that nothing is sent to sites off the list. **A listed page still sends things elsewhere:**

- images, scripts, styles, `fetch`, beacons, WebSockets, WebRTC and preconnects to any site, with whatever cookies Chrome sends there;
- `<link rel="prefetch">`, which fetches the named page even though the tab never moves to it;
- frames from any site, and forms aimed at a frame;
- anything the listed site's own server passes on.

A hostile page on a listed site can use any of these.

**No new windows.** A new window or tab would be out before anything could hold it, so pages in an agent tab cannot open one, to a listed site either: `window.open` returns nothing and a `target="_blank"` link does nothing, and the answer gives the address, marked as on the list or not, for `tab_goto`. A sign-in that opens a popup does not work there: sign in yourself, in your own tab. PDFs, downloads, embedded frames and `confirm` dialogs behave as usual. A click you make yourself with the middle button, ⌘ or ⇧ does open a tab: it is yours, not held, and not the agent's.

**Background tabs.** Chrome can drop clicks and keys sent to a tab it is not drawing. Around an input `bwork` takes small screenshots, which make Chrome draw the page without switching tabs or touching a window. A tab opened in the background also gets its zoom only when it is first drawn, so there a click is aimed after that. If the page still does not get the press or key, the answer says nothing was pressed instead of `clicked` or `pressed`; if the press or key opened a dialog, it says it arrived and that the dialog is open.

**New tabs.** `tab_open` puts the new tab in front in the agent's window, unless you are in that window: then it opens behind and the tab you are on stays in front.

**Tabs Chrome hides.** Chrome does not tell the extension the address of a tab such as `chrome://settings` or another extension's page. With your own tabs open to the agent, such a tab is not listed and every call on it is refused.

**Old tabs.** At most 8 of the agent's tabs stay open. When `tab_open` makes one more, the one unused longest is closed and the answer says which. A tab is passed over while it shows a page the agent typed, selected or uploaded something on, or one whose fields differ from how the page sent them, or one that asks before unloading; so is one with a dialog open, a call running or an upload in it, and the one you are looking at. When that leaves nothing to close, more than 8 stay open and the answer says so. A tab you have taken over is yours and is never closed, nor is any tab the agent did not open. Text you write into a page's own editor, rather than a form field, is not seen; take the tab over to keep it for certain.

**Taking a tab over.** Press **Take over** beside the tab in the popup, or drag the tab out of the agent's window or out of the `bwork` group. The agent loses it and it goes where you send it. Reload it before expecting new windows to open from it; the extension does not reload it, since that would lose what you had typed. Switching the bridge off, or Cancel on the debugging bar, does this with all of the agent's tabs at once: they stay open, leave the `bwork` group, are no longer held to the list and are not the agent's again when you switch back on. It then opens new ones, in a window of its own.

**Why the extension asks for all sites.** It adds one response header to the agent's own tabs (the one that forbids new windows), and Chrome requires `host_permissions` for that, through `declarativeNetRequestWithHostAccess`. It adds no line to Chrome's permission warning, since the debugger permission already covers reading and changing every site. Chrome could grant each listed site separately instead: it works, but asks again in its own window for every site, on top of the popup's list, and takes nothing away while the debugger permission stands. What limits the agent is not Chrome's permission but your list, the choice of tabs and the fixed set of tools.

The suites run in the downloaded Chromium, headless and in a visible window. **Branded Google Chrome has only been tried by hand**, in version 159 on macOS.

## Why an extension

- **A debugging port is not an option.** Since Chrome 136, `--remote-debugging-port` is ignored for the default profile ([announcement](https://developer.chrome.com/blog/remote-debugging-port)), and a port would hand every local program the whole browser.
- **An extension with a [native messaging](https://developer.chrome.com/docs/extensions/develop/concepts/native-messaging) host** is the route Claude in Chrome takes. `chrome.debugger` gives trusted input and the real accessibility tree, and works in a window that does not have focus.
- **The logic lives in the extension**, not in `bwork`, so that the allow list sits where an agent cannot go round it. Relaying DevTools commands instead would have reused more of the driver and exposed every cookie in the browser.

### Safari

Not built. A Safari Web Extension has no `debugger` API, so input would be synthetic (not `isTrusted`), and its native messaging reaches only the app extension it ships inside: it would need a Swift app built and signed with Xcode, relaying to `bwork` from a sandbox, or "Allow unsigned extensions" re-enabled after every Safari restart. `bwork`'s Safari support (WebDriver) cannot use your sign-ins, by Apple's design.

## Tested, and not

`node bench/bridge-test.mjs` runs 193 checks in a throwaway profile of the downloaded Chromium, headless: the popup, the tools, the refusals, the tool lists over MCP (`--browser real`, default and `--small`), the border across page loads, dialogs, a page that stops answering, changing the settings mid-call, forged titles and text, a download, and the host exiting after a quit, a kill and a browser crash. `node bench/upload-test.mjs` sends files to local pages and tries each refusal, and `blood test` covers which folders and names are refused. `node bench/popup-test.mjs` puts the popup through each of its states, including two popups at once, a sleeping worker and storage that fails. `node bench/race-test.mjs` has listed pages leave for an unlisted host mid-call, by timer, before each DevTools command, from inside the input, by going back and through a service worker, and tries an unlisted frame.

Not run: any suite in branded Google Chrome, the real Cancel button in a suite (they send the event Chrome sends), Edge and Brave, Linux, and screenshots while the screen is locked. Frames inside the page are not read or driven, though a screenshot shows them.
