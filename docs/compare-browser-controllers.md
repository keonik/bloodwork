# Why switch to Bloodwork? A comparison of browser controllers

Updated 1 January 2027 for `c32254a`. The question is about Bloodwork's own-browser mode, `bwork mcp --browser real`.

**Bloodwork is described as of `c32254a`.** Numbers marked **older (before c32254a)** were measured on earlier code. Token counts and the same-task comparison were run on 31 December and 1 January. Installing is described as of release 0.1.0, which has the same tools and the same definitions, a new popup, and refuses arguments a tool does not take. Nothing was measured again on it.

## Verdict

**For most people there is no strong reason to switch.** Playwright MCP, Chrome DevTools MCP and Claude in Chrome are widely used, and do far more.

There is one narrow reason: you want a local agent to use **your signed-in browser on a few sites you name, with no way for it to run script or read cookies**, and you get that without configuring anything. Of the tools here, only Bloodwork gives that combination by default. It suits someone willing to run new software that is not notarized and that nobody else has audited, and whose tasks are reading, simple forms and sending a file. DevTools MCP started with `--allowedUrlPattern` and `--no-javascript-evaluation` may come close; that combination was not probed.

It is not the only one with a site list, and not the strictest one: with `--allowedUrlPattern`, Chrome DevTools MCP also blocks images from unlisted sites, which Bloodwork lets a listed page load.

On one small form task Bloodwork was also the quickest and cheapest of the tools run (sections 2 and 3). One task is too little to make that the reason to switch.

## For the film

### Reasons to switch that hold at c32254a

| reason | who it is for | source | words for the screen |
|---|---|---|---|
| Off until you switch it on, and only on sites you list | someone letting an agent into a signed-in browser | section 1, [real-browser.md](real-browser.md) | **"Off until you switch it on. Only the sites you list."** |
| No script or cookie tool, with no flags | the same | section 1, probe | **"No script tool. No cookie tool. No flags needed."** |
| The agent's tab cannot move to an unlisted site | the same | probe: redirect and link click | **"A tab the agent opens can't move off your list."** Say "tab", not "nothing leaves": images and other requests from a listed page still go out |
| On one form task, quickest (4.6 s against 5.3 to 5.8) and fewest input tokens (11,408; Browser Use 12,359) | someone running an agent on small web tasks | section 2, 5 runs each | **"Same small form: Bloodwork 4.6 seconds, Playwright 5.7."** |
| The smallest tool definitions of those counted, each in its default setup: 1,817 tokens | someone paying for agent context | section 3, 5 counts | **"Its tools take about 1,800 tokens. Playwright's take 7,500."** |

"Faster than other tools" in general and "easier to install" are not reasons: the speed result is one small task.

### The earlier "does not hold up yet" points

| point | now | words for the screen |
|---|---|---|
| Install | **Changed.** One command, no build, on an Apple silicon Mac. The binary is not notarized, and the extension is still loaded by hand | "One command, then load the extension yourself." |
| Speed | **Partly changed.** A click in a background tab is fixed, and on one form task it was quicker than the other tools run (section 2) | "Background clicks: about 0.3 seconds." |
| File upload | **Changed.** It exists, from one folder you pick, off until you pick it | "Sends files only from a folder you choose." |
| Site list | **Changed.** An unlisted redirect or link is now stopped before the request is sent. A name now covers its subdomains | "A tab the agent opens can't move off your list." |

## Numbers

| number | state | one sentence for the screen |
|---|---|---|
| Click in a background tab, 6,842 → 294 ms (medians of 24 and 40) | **holds**: the later extension is c32254a's; the earlier build, `1d33383` (pull request 32, the same code as main's `5ad5c8b`), was never released | "A click in a background tab: from 6.8 seconds to 0.3." |
| The same click on a real Chrome on a MacBook, 0.26 to 0.29 s (10 clicks) | holds as a second check, unverified: no raw file in the repo; no earlier figure there, so never pair it with 6,842 | "On a MacBook with Google Chrome: 0.28 seconds." |
| Click in a tab in view, headless, 130 → 130 ms (30 each) | holds | "Ordinary clicks did not change." |
| Click in the front tab of a window out of view, about 0.3 s (297 ms, 32 clicks) | holds; **no earlier figure**, so say neither faster nor slower | none |
| Binary, 3.4 MB | holds; the exact size depends on the build (3,420,450 bytes at `c32254a`) | "One 3.4 MB program." |
| Loading a post, 117.8 s against Claude in Chrome's 88.9 s | **older (before c32254a)**; unverified: no raw file in the repo | "In an earlier trial, loading a post took longer: 118 seconds against 89." |
| Comments task, 36.7 s against 40.7 s | **older (before c32254a)**; unverified: no raw file in the repo | "In an earlier trial, reading comments took 37 seconds against 41." |
| Empty first turn, 3,887 against 14,116 tokens | **older (before c32254a)**; unverified: no raw file in the repo | "In an earlier trial, it started with far less in the agent's context." |
| Tool definitions, 1,817 tokens (Playwright MCP 7,536, DevTools MCP 14,307) | **holds** | "Its tools take about 1,800 tokens. Playwright's take 7,500, DevTools' 14,300." |
| One page snapshot, 2,763 tokens (2,537 to 3,692 across the tools) | **holds**; no advantage | none: do not claim a smaller page |
| One form task, Bloodwork 4.6 s; DevTools MCP 5.8, Playwright MCP 5.7, Browser Use 5.3 (medians of 5) | **holds** for this task | "One small form, five runs each: Bloodwork was quickest." |
| Input tokens for that task, 11,408 against 44,357 (Playwright), 77,691 (DevTools), 12,359 (Browser Use) | **holds** for this task | "On this form, about a quarter of the input tokens Playwright used." |
| README test-runner timings, 25 to 27 December | **older (before c32254a)**, built with an earlier Blood | none: keep them off screen |
| Small mode, 825 against 1,897 definition tokens | **older (before c32254a)** | none until recounted |

The trial against Claude in Chrome is one machine, one model (`claude-opus-5-5`), 5 runs a figure, at `0dd673e`, on a real site; tabs were left open between runs and the window sizes differed. No raw file for the trial is in the repo, so its figures are unverified here.

## What was compared

| tool | version (released) | how it was run here | the own-browser route |
|---|---|---|---|
| Bloodwork | 0.1.0, commit `c32254a`, built with Blood 0.0.27 | its extension, `--browser real` | the extension |
| Playwright MCP | `@playwright/mcp` 0.0.88 (17 Dec 2026) | `--cdp-endpoint` to the same browser | (see next row) |
| Playwright MCP, extension mode | 0.0.88 with Playwright Extension 0.7.0 from the Web Store | `--extension` | the extension |
| Chrome DevTools MCP | 1.17.0 (Dec 2026) | `--browserUrl` to the same browser | `--autoConnect` (not run) |
| Browser Use | 1.0.12 (8 Dec 2026), `browser-harness` 0.1.16 | `--cli-mcp`, `BU_CDP_URL` to the same browser | attaches to your running Chrome |
| Claude in Chrome | in Claude Code 2.1.358 | security and access **from docs**; speed and tokens **measured on a MacBook** (section 2) | the extension |

Everything run here used a downloaded Chromium 159.0.8154.112, headless (except the `--isolated` arm in section 2), on a throwaway profile, against local pages, with dummy data. The server processes had `HOME` pointed at a scratch directory, so none could find a real profile. Claude in Chrome needs the owner's Chrome and account, so it was not run there; the owner approved a speed and token run on their MacBook. Popularity on 30 December (Bloodwork: 31 December): Playwright MCP 41,661 GitHub stars and 9.3 M npm downloads a week, DevTools MCP 64,990 and 2.9 M, Browser Use 124,672 stars, Bloodwork 0 stars, first commit 25 December, no release.

## 1. Security

Probed with [`bench/compare/probe.mjs`](../bench/compare/probe.mjs): a "listed" and an "unlisted" local site, a dummy cookie and `localStorage` value, and a tab the "person" had open on the unlisted site. Raw: [security-probe.json](compare-browser-controllers/security-probe.json).

| | Bloodwork (`real`) | Playwright MCP, extension | Chrome DevTools MCP | Browser Use | Claude in Chrome (docs) |
|---|---|---|---|---|---|
| Off by default | **yes**: a switch in the popup [1] | yes: install, then approve each connection; a token skips the approval [2] | your own Chrome: yes, a toggle in `chrome://inspect` plus a dialog [3] | your own Chrome: yes, the same toggle and Allow prompt [4] | yes: install, sign in, `--chrome` [5] |
| Site allow-list | **yes, on by default** (empty list = nothing) | only `--allowed-origins`, off by default [6] | only `--allowedUrlPattern`, off by default [7] | **none** when driving your Chrome; only on its own Chromium [8] | per-site permission; admin allow-list on Team and Enterprise [9] |
| Who enforces it | the extension [1] | the MCP server, by intercepting requests [6] | the browser [7] | a guard in the tool [8] | the extension and, in auto mode, a model classifier [9][10] |
| Maker calls it a security boundary | no such phrase; [real-browser.md](real-browser.md) says "enforced in the extension" and lists exceptions | **no**: "does *not* serve as a security boundary and does *not* affect redirects" [6] | a "guardrail", "not a complete network sandbox" [11] | **no**: "A guard for an aligned model, not a sandbox" [8] | not claimed; "The risk is not zero" [12] |
| Probe: open an unlisted URL | refused | refused (with the flag) | refused (with the flag) | no list to test | not run |
| Probe: listed page redirects to unlisted | request **never sent** | request **is sent**; no content came back | request **never sent** | no list to test | not run |
| Probe: click a link to unlisted | request **never sent** | request never sent (with the flag) | request never sent | no list to test | not run |
| Probe: image on a listed page from unlisted | **loads** | loads | **blocked** | no list to test | not run |
| Run arbitrary JavaScript | **no such tool** | **yes, by default**: `browser_evaluate`, and `browser_run_code_unsafe`, "RCE-equivalent" [13] | **yes, by default**: `evaluate_script`; `--no-javascript-evaluation` removes it [14] | **yes**: `js()`, and arbitrary **Python on your computer** [15] | yes: `javascript_tool` [16] |
| Read cookies, storage | **no** | yes (probed) [17] | yes (probed, through script) | yes (probed, script and raw CDP) | script tool, so yes for what a page's script can read [16] |
| Your other tabs | hidden unless you open them in the popup, then listed sites only (probed hidden) | hidden unless you pick them (probed hidden) | **all of them** (probed) [3] | **all of them** (probed) | works in its own tab group; you can hand it a tab [18] |
| Telemetry | none found in the source | none found in the package | **on by default** (Google), plus CrUX lookups [19] | **on by default** (PostHog): model, steps, timing, visited URLs without query strings, errors, results; never task text or code [20] | Claude Code's metrics, on by default [21] |

With `--extension` and no flag, Playwright's agent opened the unlisted site, ran script, and read the dummy cookie. With `--allowed-origins` it could not open it, but `browser_run_code_unsafe` is still there, and by its maker's description that can do anything the server can.

Page content goes to whichever model you use, with every tool. It stays on your computer only with a local model. Claude in Chrome from Claude Code also connects through Anthropic's `bridge.claudeusercontent.com` [22].

**What is truly different:** no script tool, no cookie tool, an allow-list that is on from the start, a separate window, and no telemetry found in its source, all without flags.

**What is not different:** opt-in (all have it), not seeing your other tabs (Playwright's extension too), a site allow-list (Playwright and DevTools have flags, Claude in Chrome has permissions), sign-ins (all).

**Limits of Bloodwork's claim:** it binds only the `tab_*` tools. An agent that also has a shell can do what you can, including running `bwork` in its launched mode. Any program running as you can connect to the bridge socket while it is on. On a listed site the agent can do anything you can. A listed page can still send requests elsewhere (images, scripts, frames, forms aimed at a frame, prefetch). A tab you open or take over is not held to the list. The extension now asks Chrome for access to all sites, which it needs to stop the navigations.

Screen: **"Off until you switch it on, only your sites, and no script or cookie tool: no flags needed."**

## 2. Speed

**The same task across tools** (1 January 2027, `c32254a`). [`agent.mjs`](../bench/compare/agent.mjs): open an order form, fill it, submit it, report the code. `claude-sonnet-5-6`, Claude Code 2.1.358, a fresh session, browser and server each run, 5 runs a tool, interleaved, Apple M4 Max, macOS 27.3, one run at a time, load 1.9 to 5.7. Every run passed. Raw: [agent.json](compare-browser-controllers/agent.json).

Turns, tool calls, input tokens, output tokens and list price are medians of 5.

| | seconds, median (range) | turns | tool calls | input tokens, median | output tokens | list price, USD |
|---|---|---|---|---|---|---|
| Bloodwork | **4.6** (4.4 to 4.7) | 5 | 4 | **11,408** | 373 | **0.0096** |
| Browser Use | 5.3 (4.9 to 5.7) | 3 | 2 | 12,359 | 286 | 0.0143 |
| Playwright MCP, CDP | 5.7 (5.3 to 6.4) | 6 | 5 | 44,357 | 364 | 0.0145 |
| Playwright MCP, extension | 5.7 (5.4 to 6.5) | 6 | 5 | 44,357 | 364 | 0.0145 |
| Chrome DevTools MCP | 5.8 (4.9 to 5.9) | 5 | 4 | 77,691 | 411 | 0.0178 |
| Playwright MCP, `--isolated`, visible Chrome | 6.4 (6.1 to 6.8) | 6 | 5 | 44,512 | 364 | 0.0146 |

The seconds are the whole `claude` command, most of it the model. Bloodwork did the filling in one `tab_steps` call. Input tokens are mostly cache reads, and the price is the list price, not charged on a subscription. The last row is there to compare machines: unlike the others it starts its own visible Google Chrome 159, through `npx`, inside the timed command.

The price is the median, with a warm cache. The first run of each tool cost more: USD 0.018 for Bloodwork, 0.022 for Browser Use, 0.045 for Playwright (CDP) and 0.075 for DevTools. DevTools' input tokens ran from 61,541 to 77,696.

Screen: **"Same small form, five runs each: Bloodwork 4.6 seconds, Playwright 5.7, Chrome's own server 5.8."** Say "on one small task".

**One tool call, no model** ([`direct.mjs`](../bench/compare/direct.mjs), [direct.json](compare-browser-controllers/direct.json)): 5 rounds of 10 calls each on the catalog page, headless Chromium 159.0.8154.112, medians in ms.

| | read the page's text | snapshot | click a button |
|---|---|---|---|
| Bloodwork | 1.7 | 8.2 | 122 |
| Browser Use | 3.0 | 16 | 4 |
| Playwright MCP, CDP | 509 | 4.6 | 533 |
| Playwright MCP, extension | 505 | 4.8 | 535 |
| Chrome DevTools MCP | 215 | 4.7 | 248 |

These are the times an agent waits, not like-for-like work: each tool waits for a different thing after a call, and each read is a different call. Every click arrived. Beside a model that takes seconds, the differences matter little.

Screen: none.

**Claude in Chrome, measured on the MacBook** (31 December 2026, with the owner's approval; [kit](compare-browser-controllers/macbook-kit/README.md)). The order task, `claude-sonnet-5-6`, 5 fresh sessions each, local page. Raw: [macbook-results.jsonl](../bench/compare/macbook-results.jsonl). Apple M4 Max MacBook Pro, macOS 26.6.2, Google Chrome 159.0.8154.113, Claude Code 2.1.358, load 2.7 to 5.6. Claude in Chrome 1.0.123 (version inferred from the profile) against Playwright MCP 0.0.88 `--isolated`.

| on the MacBook | passed | seconds, median (range) | turns | input tokens | output tokens |
|---|---|---|---|---|---|
| Claude in Chrome | 5/5 | 6.9 (6.6 to 13.4) | 4 (4 to 6) | 57,021 (56,985 to 92,055) | 564 |
| Playwright MCP | 5/5 | 6.2 (6.1 to 6.3) | 6 | 44,517 | 364 |

Two of the five Chrome runs added a coordinate click and a 3 s wait, and took about 13 s. Claude in Chrome's median time is 11% longer than Playwright's.

**Do not set these seconds beside seconds from another machine.** Claude in Chrome can be set against the other tools only through each one's gap to Playwright on its own machine. The bridge is the `--isolated` arm, run the same way on both machines:

| on its own machine | median seconds against Playwright `--isolated` |
|---|---|
| Claude in Chrome, visible (MacBook) | 11% longer |
| Bloodwork, headless (Glazed) | 28% less |

Do not turn these into a Bloodwork-against-Claude-in-Chrome figure on screen. Claude in Chrome ran in a visible browser and Bloodwork in a headless one, and the bridge arm alone pays for starting Chrome. Against the headless Playwright that attaches the way Bloodwork's arm does, Bloodwork's median is 19% less.

Screen: **"On a MacBook, Claude in Chrome did the same small task in 6.9 seconds, Playwright in 6.2."** This says nothing about Bloodwork.

**Bloodwork against itself** ([pull request 33](https://github.com/keonik/bloodwork/pull/33)): wall time of the whole `bwork bridge tab_click` command on a one-button local page, one Mac, one downloaded Chromium 159.0.8154.112, versions alternating over 4 rounds, load 1.4 to 4.5, one warm-up click dropped per launch. Raw: [clicks-solo2.log](../bench/compare/clicks-solo2.log), where `base` is the table's "before", `after` is its "after", and `before` is the third build below.

| click | before (`1d33383`) | after (`c32254a`'s extension) |
|---|---|---|
| in a tab behind another tab | 6,842 ms (n=24, 6,749 to 7,017) | **294 ms** (n=40, 262 to 389) |
| in a tab in view, headless, first round left out | 130 ms (n=30) | 130 ms (n=30) |
| in the front tab, first two after opening, window still in view | 151.5 ms (n=8) | 157 ms (n=8) |
| in the front tab, window out of view | not measured | 297 ms (n=32) |

The run also had a third build, `1a1bcab`, an earlier commit of pull request 33: its front tab out of view took 285 ms (n=32). It is not the "before" of any figure here. Whether the window was in view was read after each series, not at each click; the two front-tab groups are split by the jump in the times.

**Left out:** the first headless round (13:00:44 to about 13:01:15 on 31 December) ran beside another video render and other heavy processes, so it is dropped for every build. Its samples in the render window were not slower than the rest (front-tab medians 113 and 129 ms against 129.5 and 135.5 later). No background-click or out-of-view sample falls in that window.

"Background" means behind the selected tab of the agent's window. The window itself was out of view in that run, so it says nothing about a visible window. On a real Google Chrome 159 on a MacBook, with the same extension code, 10 background clicks took 0.26 to 0.29 s and a visible front-tab click 0.141 s (median). These two MacBook figures are unverified: no raw file in the repo.

## 3. Cost to the agent

Counted 31 December 2026 at `c32254a`, 5 times each; medians. The counts on Glazed vary by 2 tokens at most.

Input tokens counted by the API (`claude-sonnet-5-6`, Claude Code 2.1.358) as the difference with and without the item. Raw: [tokens.json](compare-browser-controllers/tokens.json), [tool-definitions.json](compare-browser-controllers/tool-definitions.json).

| | tools | definitions, tokens | one snapshot of the catalog page, tokens |
|---|---|---|---|
| Bloodwork | 15 | **1,817** | 2,763 |
| Playwright MCP (both modes) | 25 | 7,536 | 3,692 |
| Chrome DevTools MCP | 38 | 14,307 | **2,537** |
| Browser Use | 4 | 3,069 | 2,752 (filtered in Python, as its guide says) |
| Claude in Chrome, **on the MacBook** | 20 | 12,196 (12,863 less the 667 baseline; 5 runs) | not measured |

The page is a heading, a button and a 30-row table ([snapshots](compare-browser-controllers/)). Browser Use's figure includes the guide its server sends, as much of it as Claude Code passes on. Claude Code can defer tool definitions until they are needed, which shrinks the gap in the second column; here they were all loaded.

At `0dd673e` Bloodwork had 13 tools at 1,527 tokens, and a snapshot of 5,183 tokens that scrambled tables; that is fixed and the [snapshot](compare-browser-controllers/snapshot-bwork.txt) is in page order. The `0dd673e` figures are unverified: no raw file in the repo.

Screen: **"Its tools take about 1,800 tokens. Playwright's take 7,500."** This is the cost of offering the tools. For the cost of a whole task see the table in section 2.

## 4. Access

| | Bloodwork (`real`) | Playwright MCP | Chrome DevTools MCP | Browser Use | Claude in Chrome |
|---|---|---|---|---|---|
| Agents and models | any MCP client; any model. Real mode not tried with a local model | any MCP client; any model | any MCP client; any model | any MCP client or a shell; any model | Claude only, on a paid plan; not API keys, Bedrock or Vertex [5] |
| To install | [one command](install.md), then load the extension unpacked in developer mode; the binary is not notarized | Node 20+; `npx`; Web Store extension for your own browser | Node 20.19+ or 22.12+; `npx` | Python 3.11+ | Web Store extension, sign in |
| Size on disk | **3.4 MB** binary + extension | about 19 MB of packages + Node | about 11 MB + Node | about 124 MB + Python | not measured |
| Price, licence | free, MIT | free, Apache-2.0 | free, BSD-3-Clause (GitHub's reading) | free, MIT; paid cloud optional | part of a paid Claude plan; proprietary |
| Systems | macOS 15+ on Apple silicon; Linux path written, **never run**; no Windows | macOS, Linux, Windows | macOS, Linux, Windows | macOS, Linux, Windows | macOS, Linux, Windows; no WSL [5] |
| Your browser and sign-ins | yes. Branded Google Chrome tried by hand on macOS only ([real-browser.md](real-browser.md#tested-and-not)) | yes, extension mode; Chrome and Edge | yes, `--autoConnect`, Chrome 144+ | yes | yes; the help page says Chrome only, the Claude Code page also lists other Chromium browsers |

Screen: **not supported** as a reason to switch. Every alternative has its extension in a store or needs none.

## 5. Where Bloodwork is worse

- **No Web Store listing.** You load the extension unpacked, in developer mode, and reload it by hand after an update. The binary is not notarized.
- **Young and unproven.** A first release, days old, no outside users, no audit.
- **Missing:** no JavaScript tool, no console or network tools, no download handling the agent can see, no hover or drag, no frames, no way to answer a dialog, no coordinate clicks. Some of these are the point of its security model, and they are still missing.
- **Popups:** pages in the agent's tabs cannot open new windows, so a sign-in that uses a popup does not work there.
- **Limits:** at most 8 agent tabs; the bridge serves one call at a time, and one browser profile at a time.
- **One platform** tested.
- **Other sites:** DevTools MCP with `--allowedUrlPattern` blocks every request to them; Bloodwork blocks only the page moving there.
- **Setup:** the most steps of any tool here. An entry means `https` and the default port unless written otherwise.

Screen: **"Brand new, and it does less: no scripts, no console or network tools, no frames."**

## Reproducing

```sh
bench/compare/setup.sh                 # the versions above, into /tmp/bwcmp
node bench/compare/schemas.mjs         # tool definitions
node bench/compare/probe.mjs           # security probes
node bench/compare/tokens.mjs          # 45 Claude Code sessions
node bench/compare/direct.mjs          # tool call times, no model
node bench/compare/agent.mjs           # 30 Claude Code sessions
```

Run the last two alone on a quiet machine. The Claude sessions use the signed-in subscription, with no built-in tools, settings, `CLAUDE.md` or memory.

## Sources

Other tools' sources read or fetched 30 December 2026. Playwright source links are at `0b42939`.

1. [extension/background.js](../extension/background.js): `settings` (off, empty list), `allowed` (matching), `blocked` (refusal), `TOOLS`; [src/mcp.blood](../src/mcp.blood) `REAL_TOOLS`; [real-browser.md](real-browser.md).
2. [Playwright extension README](https://github.com/microsoft/playwright/blob/0b42939eb4c6c2a6920eebefa130c29e52f411a2/packages/extension/README.md): approval dialog, token, tab ownership.
3. [DevTools MCP advanced usage](https://github.com/ChromeDevTools/chrome-devtools-mcp/blob/chrome-devtools-mcp-v1.17.0/docs/advanced-usage.md): `autoConnect`, "has access to all open windows".
4. `browser-use --help` and [`browser_harness/daemon.py`](https://github.com/browser-use/browser-harness) (`DevToolsActivePort`), and its `SKILL.md`.
5. [Use Claude Code with Chrome](https://code.claude.com/docs/en/chrome).
6. [Playwright MCP README](https://github.com/microsoft/playwright-mcp/blob/v0.0.88/README.md), `--allowed-origins`; "Playwright MCP is **not** a security boundary".
7. `chrome-devtools-mcp --help`, `--allowedUrlPattern` (Chrome 149+).
8. [`browser_use/domains.py`](https://github.com/browser-use/browser-use/blob/1.0.12/browser_use/domains.py) header; [`mcp/cli_mcp.py`](https://github.com/browser-use/browser-use/blob/1.0.12/browser_use/mcp/cli_mcp.py): domain limits are for its own Chromium (`--mcp`), not `--cli-mcp`.
9. [Claude in Chrome permissions guide](https://support.claude.com/en/articles/12902446-claude-in-chrome-permissions-guide) (18 November 2026).
10. [Claude Code with Chrome, "Manage site permissions"](https://code.claude.com/docs/en/chrome): in auto mode the extension can skip its per-site check.
11. [DevTools MCP SECURITY.md](https://github.com/ChromeDevTools/chrome-devtools-mcp/blob/main/SECURITY.md), "Network guardrails".
12. [Use Claude in Chrome safely](https://support.claude.com/en/articles/12902428-use-claude-in-chrome-safely).
13. [Playwright MCP README](https://github.com/microsoft/playwright-mcp/blob/v0.0.88/README.md), `browser_evaluate`, `browser_run_code_unsafe`.
14. [DevTools MCP SECURITY.md](https://github.com/ChromeDevTools/chrome-devtools-mcp/blob/main/SECURITY.md), "JavaScript evaluation".
15. [`mcp/cli_mcp.py`](https://github.com/browser-use/browser-use/blob/1.0.12/browser_use/mcp/cli_mcp.py): "Code runs in this server's process: it can read the server's environment ... and files". The probe ran a subprocess.
16. The `javascript_tool` description inside the Claude Code 2.1.358 binary.
17. [Playwright extension README](https://github.com/microsoft/playwright/blob/0b42939eb4c6c2a6920eebefa130c29e52f411a2/packages/extension/README.md): "Clients can read browser-wide data such as cookies"; [cdpPolicy.ts](https://github.com/microsoft/playwright/blob/0b42939eb4c6c2a6920eebefa130c29e52f411a2/packages/extension/src/cdpPolicy.ts) refuses only changes.
18. [Claude Code with Chrome](https://code.claude.com/docs/en/chrome), "Browser tabs after you clear..."; [getting started](https://support.claude.com/en/articles/12012173-get-started-with-claude-in-chrome).
19. [DevTools MCP README](https://github.com/ChromeDevTools/chrome-devtools-mcp/blob/chrome-devtools-mcp-v1.17.0/README.md), "Usage statistics" and CrUX.
20. [`telemetry/service.py`](https://github.com/browser-use/browser-use/blob/1.0.12/browser_use/telemetry/service.py), the notice it prints; `ANONYMIZED_TELEMETRY=false` turns it off.
21. [Claude Code data usage](https://code.claude.com/docs/en/data-usage), "Telemetry services".
22. [Claude Code with Chrome](https://code.claude.com/docs/en/chrome), "Common error messages".
