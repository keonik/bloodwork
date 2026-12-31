# Store listing

Paste into the **Store listing** tab. The name and the short description come from the manifest in the zip.

**Name:** Bloodwork bridge

**Short description:** Lets a local agent drive this browser through bwork. Off until you switch it on, and only on sites you allow.

**Category:** Developer Tools

**Language:** English

## Description

```text
Lets an AI agent on your own Mac work in the Chrome you already use, with your sign-ins, on the sites you list.

You need bwork, the command-line program this extension talks to: https://github.com/keonik/bloodwork. Without it the extension does nothing. bwork is released for Apple silicon Macs, free and open source. Point any agent that speaks MCP at `bwork mcp --browser real`.

What the agent can do on a listed site
- open, read and close tabs of its own, in its own window
- click, type, choose options, press keys, scroll and take screenshots
- give a page a file from one folder you picked, if you picked one

What you control
- It is off until you agree to where page content goes and switch it on.
- It works only on the sites in your list. A page in the agent's tab cannot move to a site off the list.
- Your own tabs are closed to it unless you open them, and then only those on listed sites.
- The dot on the toolbar icon, a red border on the page and Chrome's own debugging bar show when it is driving. Cancel on that bar switches it off.
- You can take a tab over at any time. Switching off hands you all of the agent's tabs.

What it does not do
- It gives the agent no way to run scripts, or to read cookies or saved passwords.
- It does not make a page safe to obey. A page can ask the agent for things. List only sites where you would let the agent do anything you can do there.
- A listed page can still load images, scripts and frames from other sites, as it does for you.

Page content goes to bwork on your Mac and to the agent you connected, which may send it to the company that runs its model. The developer receives nothing.

How it works, with its limits: https://github.com/keonik/bloodwork/blob/main/docs/real-browser.md
```

## Links

| Field | Value |
|---|---|
| Homepage URL | `https://github.com/keonik/bloodwork` |
| Support URL | `https://github.com/keonik/bloodwork/issues` |
| Official URL | none, unless you have verified a site in Search Console |
| Mature content | no |

## Pictures

| File | Size | Shows |
|---|---|---|
| store icon: `extension/icon-128.png` | 128x128 | the mark. Ready |
| screenshot 1 | 1280x800, no padding | the popup, on and connected, with two listed sites |
| screenshot 2 | 1280x800 | the agent's window on a demo page: red border, label, red tab group |
| screenshot 3 | 1280x800 | an address off the list refused |
| screenshot 4 | 1280x800 | choosing the upload folder |
| screenshot 5 | 1280x800 | an agent session beside the page it drives |
| small promo tile: `store/icon/tile-440x280.png` | 440x280, optional | the mark, no text. **Waiting for the owner's approval** |

The SVG sources are in `store/icon/`. The screenshots are still to be made. Demo pages only: no real accounts, names or addresses. One screenshot is the minimum.
