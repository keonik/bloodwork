# Why switch to Bloodwork? A comparison of browser controllers

Checked 30 December 2026. The question is about Bloodwork's own-browser mode, `bwork mcp --browser real`.

**Everything said here about Bloodwork describes commit `0dd673e`.** Fixes are on the way (setup steps, the site entry, a new popup, speed, file upload), so sections 1, 4 and 5 need checking again once they merge. **Speed has not been measured**, and the token counts in section 3 are provisional: both are held until those fixes are in.

## Verdict

**For most people there is no strong reason to switch.** Playwright MCP, Chrome DevTools MCP and Claude in Chrome are released, widely used, and do far more.

There is one narrow reason: you want a local agent to use **your signed-in browser on a few sites you name, with no way for it to run script or read cookies**, and you get that without configuring anything. Of the tools here, only Bloodwork gives that combination by default. It suits someone willing to build from source and run week-old software that nobody else has audited, and whose tasks are reading and simple forms. DevTools MCP started with `--allowedUrlPattern` and `--no-javascript-evaluation` may come close; that combination was not probed.

It is not the only one with a site allow-list, and not the strongest one: Chrome DevTools MCP's stops the request from being sent at all, and Bloodwork's does not.

This verdict does not rest on speed, which is not measured.

## What was compared

| tool | version (released) | how it was run here | the own-browser route |
|---|---|---|---|
| Bloodwork | 0.1.0, commit `0dd673e` (29 Dec 2026), built with Blood 0.0.22 | its extension, `--browser real` | the extension |
| Playwright MCP | `@playwright/mcp` 0.0.88 (17 Dec 2026) | `--cdp-endpoint` to the same browser | (see next row) |
| Playwright MCP, extension mode | 0.0.88 with Playwright Extension 0.7.0 from the Web Store | `--extension` | the extension |
| Chrome DevTools MCP | 1.17.0 (Dec 2026) | `--browserUrl` to the same browser | `--autoConnect` (not run) |
| Browser Use | 1.0.12 (8 Dec 2026), `browser-harness` 0.1.16 | `--cli-mcp`, `BU_CDP_URL` to the same browser | attaches to your running Chrome |
| Claude in Chrome | in Claude Code 2.1.358 | **not run, from docs** | the extension |

Everything run here used a downloaded Chromium 159.0.8154.112, headless, on a throwaway profile, against local pages, with dummy data. The server processes had `HOME` pointed at a scratch directory, so none could find a real profile. Claude in Chrome needs the owner's Chrome and account, so it was not run. Popularity on 30 December: Playwright MCP 41,661 GitHub stars and 9.3 M npm downloads a week, DevTools MCP 64,990 and 2.9 M, Browser Use 124,672 stars, Bloodwork 0 stars, first commit 25 December, no release.

## 1. Security

Probed with [`bench/compare/probe.mjs`](../bench/compare/probe.mjs): a "listed" and an "unlisted" local site, a dummy cookie and `localStorage` value, and a tab the "person" had open on the unlisted site. Raw: [security-probe.json](compare-browser-controllers/security-probe.json).

| | Bloodwork (`real`) | Playwright MCP, extension | Chrome DevTools MCP | Browser Use | Claude in Chrome (docs) |
|---|---|---|---|---|---|
| Off by default | **yes**: a box in the popup [1] | yes: install, then approve each connection; a token skips the approval [2] | your own Chrome: yes, a toggle in `chrome://inspect` plus a dialog [3] | your own Chrome: yes, the same toggle and Allow prompt [4] | yes: install, sign in, `--chrome` [5] |
| Site allow-list | **yes, on by default** (empty list = nothing) | only `--allowed-origins`, off by default [6] | only `--allowedUrlPattern`, off by default [7] | **none** when driving your Chrome; only on its own Chromium [8] | per-site permission; admin allow-list on Team and Enterprise [9] |
| Who enforces it | the extension [1] | the MCP server, by intercepting requests [6] | the browser [7] | a guard in the tool [8] | the extension and, in auto mode, a model classifier [9][10] |
| Maker calls it a security boundary | no such phrase; [real-browser.md](real-browser.md) says "enforced in the extension" and lists exceptions | **no**: "does *not* serve as a security boundary and does *not* affect redirects" [6] | a "guardrail", "not a complete network sandbox" [11] | **no**: "A guard for an aligned model, not a sandbox" [8] | not claimed; "The risk is not zero" [12] |
| Probe: open an unlisted URL | refused | refused (with the flag) | refused (with the flag) | no list to test | not run |
| Probe: listed page redirects to unlisted | request **is sent**; agent gets nothing | request **is sent**; no content came back | request **never sent** | no list to test | not run |
| Run arbitrary JavaScript | **no such tool** | **yes, by default**: `browser_evaluate`, and `browser_run_code_unsafe`, "RCE-equivalent" [13] | **yes, by default**: `evaluate_script`; `--no-javascript-evaluation` removes it [14] | **yes**: `js()`, and arbitrary **Python on your computer** [15] | yes: `javascript_tool` [16] |
| Read cookies, storage | **no** | yes (probed) [17] | yes (probed, through script) | yes (probed, script and raw CDP) | script tool, so yes for what a page's script can read [16] |
| Your other tabs | hidden unless you tick a box, then listed sites only (probed hidden) | hidden unless you pick them (probed hidden) | **all of them** (probed) [3] | **all of them** (probed) | works in its own tab group; you can hand it a tab [18] |
| Telemetry | none found in the source | none found in the package | **on by default** (Google), plus CrUX lookups [19] | **on by default** (PostHog): model, steps, timing, visited URLs without query strings, errors, results; never task text or code [20] | Claude Code's metrics, on by default [21] |

With `--extension` and no flag, Playwright's agent opened the unlisted site, ran script, and read the dummy cookie. With `--allowed-origins` it could not open it, but `browser_run_code_unsafe` is still there, and by its maker's description that can do anything the server can.

Page content goes to whichever model you use, with every tool. It stays on your computer only with a local model. Claude in Chrome from Claude Code also connects through Anthropic's `bridge.claudeusercontent.com` [22].

**What is truly different:** no script tool, no cookie tool, an allow-list that is on from the start, a separate window, and nothing sent to the maker, all without flags.

**What is not different:** opt-in (all have it), not seeing your other tabs (Playwright's extension too), a site allow-list (Playwright and DevTools have flags, Claude in Chrome has permissions), sign-ins (all).

**Limits of Bloodwork's claim:** it binds only the `tab_*` tools. An agent that also has a shell can do what you can, including running `bwork` in its launched mode. Any program running as you can connect to the bridge socket while it is on. On a listed site the agent can do anything you can. The allow-list does not stop a request from reaching an unlisted site, with your cookies, if a click or redirect sends it there.

Screen: **"Off until you switch it on, only your sites, and no script or cookie tool: no flags needed."**

## 2. Speed

**Not measured; on hold.** No timing from this work should be quoted. The scripts are ready: [`direct.mjs`](../bench/compare/direct.mjs) (one tool call, no model) and [`agent.mjs`](../bench/compare/agent.mjs) (fill, submit and read, 5 fresh Claude sessions per tool).

Screen: **not supported.**

## 3. Cost to the agent

**Provisional.** Counted once, at `0dd673e`, before the hold; to be counted again after the fixes.

Input tokens counted by the API (`claude-sonnet-5-6`, Claude Code 2.1.358) as the difference with and without the item. Raw: [tokens.json](compare-browser-controllers/tokens.json), [tool-definitions.json](compare-browser-controllers/tool-definitions.json).

| | tools | definitions, tokens | one snapshot of the catalog page, tokens |
|---|---|---|---|
| Bloodwork | 13 | **1,527** | 5,183 |
| Playwright MCP (both modes) | 25 | 7,536 | 3,692 |
| Chrome DevTools MCP | 38 | 14,308 | **2,537** |
| Browser Use | 4 | 3,070 | 2,752 (filtered in Python, as its guide says) |
| Claude in Chrome | not measured | not measured | not measured |

The page is a heading, a button and a 30-row table ([snapshots](compare-browser-controllers/)). Browser Use's figure includes the guide its server sends, as much of it as Claude Code passes on. Claude Code can defer tool definitions until they are needed, which shrinks the gap in the second column; here they were all loaded.

**Bloodwork's snapshot is the largest and is wrong on tables.** It prints nodes breadth first ([background.js](../extension/background.js), `render`), so every row appears empty and its cells come later, mixed with the other rows' cells ([snapshot-bwork.txt](compare-browser-controllers/snapshot-bwork.txt)). An agent has to use `tab_read` to know which price belongs to which item. This is a bug.

Screen: **not supported** until counted again.

## 4. Access

| | Bloodwork (`real`) | Playwright MCP | Chrome DevTools MCP | Browser Use | Claude in Chrome |
|---|---|---|---|---|---|
| Agents and models | any MCP client; any model. Real mode not tried with a local model | any MCP client; any model | any MCP client; any model | any MCP client or a shell; any model | Claude only, on a paid plan; not API keys, Bedrock or Vertex [5] |
| To install | **build from source** with Blood 0.0.22, load the extension unpacked in developer mode, `bwork bridge install` | Node 20+; `npx`; Web Store extension for your own browser | Node 20.19+ or 22.12+; `npx` | Python 3.11+ | Web Store extension, sign in |
| Size on disk | **3.3 MB** binary + 48 KB extension | about 19 MB of packages + Node | about 11 MB + Node | about 124 MB + Python | not measured |
| Price, licence | free, MIT | free, Apache-2.0 | free, BSD-3-Clause (GitHub's reading) | free, MIT; paid cloud optional | part of a paid Claude plan; proprietary |
| Systems | macOS on Apple silicon; Linux path written, **never run**; no Windows | macOS, Linux, Windows | macOS, Linux, Windows | macOS, Linux, Windows | macOS, Linux, Windows; no WSL [5] |
| Your browser and sign-ins | yes. **Never run on branded Google Chrome with a visible window and a real profile** ([real-browser.md](real-browser.md#tested-and-not)) | yes, extension mode; Chrome and Edge | yes, `--autoConnect`, Chrome 144+ | yes | yes; the help page says Chrome only, the Claude Code page also lists other Chromium browsers |

Screen: **not supported** as a reason to switch. Every alternative is easier to get.

## 5. Where Bloodwork is worse

- **Not released.** No download, no Web Store listing. You build it with a young toolchain.
- **Young and unproven.** Days old, no outside users, no audit. The own-browser mode has only been run headless on a throwaway profile.
- **Missing:** no JavaScript tool, no file upload, no download handling the agent can see, no console or network tools, no batch or fill-form tool, no hover or drag, no frames, no way to answer a dialog, no coordinate clicks. These are partly the point of its security model, and they are still missing.
- **Snapshot** broken on tables, and the largest of the four in tokens.
- **One agent at a time**: the host serves one client after another. Playwright's extension gives each client its own tabs [2].
- **One platform** tested.
- **Redirects:** DevTools MCP with `--allowedUrlPattern` blocks the request; Bloodwork only withholds the result.
- **Setup:** the most steps of any tool here, and site entries are strict (an entry without a port means the default port only).

Screen: **"Not released yet, and it does less: no scripts, no file upload, no console or network tools."**

## Reproducing

```sh
bench/compare/setup.sh                 # the versions above, into /tmp/bwcmp
node bench/compare/schemas.mjs         # tool definitions
node bench/compare/probe.mjs           # security probes
node bench/compare/tokens.mjs          # 9 Claude Code sessions
node bench/compare/direct.mjs          # tool call times, no model (on hold)
node bench/compare/agent.mjs           # 25 Claude Code sessions (on hold)
```

Run the last two alone on a quiet machine. The Claude sessions use the signed-in subscription, with no built-in tools, settings, `CLAUDE.md` or memory.

## Sources

Read or fetched 30 December 2026. Playwright source links are at `0b42939`.

1. [extension/background.js](../extension/background.js) lines 11 (off, empty list), 15-31 (matching), 43-47 (refusal), 511 (the tools); [src/mcp.blood](../src/mcp.blood) line 60 (the tool list); [real-browser.md](real-browser.md).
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
