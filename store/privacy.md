# Privacy: Bloodwork bridge

For the Chrome extension **Bloodwork bridge** and the part of `bwork` it talks to. Last changed 31 December 2026.

**The developer receives nothing.** The extension has no server, analytics or error reporting, and makes no network requests of its own. It talks to one thing: `bwork`, on your computer.

## What it hands over

Nothing until you agree in the popup and switch it on. It stays on, also after Chrome restarts, until you switch it off. While it is on, when a program on your computer asks through `bwork`, the extension gives it, for the agent's own tabs on [sites you list](../docs/real-browser.md#what-an-entry-covers):

- the page's text, and the names and values of its controls, including what is typed in its fields. A password field's value is given as dots, which show its length;
- a screenshot, which also shows frames from other sites;
- the page's address and title, and the kind and text of a dialog it opens;
- the address of a page it was stopped from opening;
- your settings: the site list and whether your own tabs are open to the agent;
- after an upload, the file's name and size.

If you open your own tabs to the agent, this covers your tabs on listed sites too.

**Where it goes from there.** `bwork` passes it to the program that asked, normally your agent. Your agent may send it to the company that runs its model, under that company's terms. While the bridge is on, any program running as you can ask.

**What pages get.** The clicks, keys and text the agent sends, and any file it uploads from the folder you picked. Anything a page is given can go wherever that page sends it.

## What is stored

In the extension's storage on your computer, not synced:

| What | Until |
|---|---|
| on or off, your agreement, the site list, whether your own tabs are open | you change it |
| text typed in the popup's site box and not added | you add or clear it |
| the upload folder's path and its two disk numbers | you turn uploads off |
| the last five files sent: name, site, time, and whether it is certain the page got it | five newer ones |
| a random number for this browser profile, and two marks saying whether another profile has or had the bridge | you remove the extension |

In memory only: which tabs, window and group are the agent's, when each was last used, and which page the agent last typed on. It is cleared when you switch off, when Chrome restarts and when the extension updates.

`bwork` keeps the random number and an empty lock file in `~/.cache/bwork/`, next to the socket. The bridge writes no page content to disk. Your agent may keep its own logs.

**To delete it all,** remove the extension in Chrome and run `bwork uninstall`, or `bwork bridge uninstall` for a build from source and delete `~/.cache/bwork/`.

## Limited use

The use of information received from Google APIs will adhere to the [Chrome Web Store User Data Policy](https://developer.chrome.com/docs/webstore/program-policies/user-data-faq), including the Limited Use requirements. Data is used only to let your agent read and operate the pages you list. It is not sold, used for advertising or used to judge creditworthiness, and the developer cannot read it.

## Questions

[Open an issue](https://github.com/keonik/bloodwork/issues). Do not put private page content in one.
