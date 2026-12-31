# Claude in Chrome on the MacBook: run kit

For MacBook Manager. It measures the same order task that runs on Glazed, this time with Claude in Chrome in the owner's Chrome. The owner approved this. It uses the Claude subscription, no API key.

**Time on one machine can only be compared with time on the same machine.** So run a control on this MacBook too: Playwright MCP with `--isolated`, which starts Google Chrome with a temporary profile and never touches the owner's. Add the `bwork` arm if a throwaway-profile setup is still there.

## What you need

Claude Code signed in with the subscription, Node 22 or later, Google Chrome, the Claude in Chrome extension signed in, and these three files in one folder: `run.mjs`, `site.mjs`, `README.md`. Nothing else is installed (`npx` fetches Playwright MCP 0.0.88 on first use; run `npx -y @playwright/mcp@0.0.88 --version` once beforehand so the download is not timed).

The only site is the local one `run.mjs` serves on `http://127.0.0.1:8765`. Do not open any real site. The data is made up.

## Before

1. Close other heavy work. Chrome in front, its window visible, the screen unlocked, nobody using the Mac during a run.
2. One untimed trial: `node run.mjs task chrome`. If Chrome asks to allow `127.0.0.1:8765`, allow it, then delete `results.jsonl`.
3. Note the window size and the Claude in Chrome extension version.

## Runs, in this order

Five rounds. Each command is one fresh Claude session.

```sh
node run.mjs definitions none
node run.mjs definitions chrome
node run.mjs definitions playwright
node run.mjs task chrome
node run.mjs task playwright
node run.mjs snapshot chrome
node run.mjs snapshot playwright
```

After each round, close the tabs the run opened. In rounds 2 and 4, run `playwright` before `chrome`. That is 7 commands a round and 11 sessions (`snapshot` takes 3), so 55 sessions; `task` alone is 10. **These are on top of the 70 approved for Glazed: check with the owner, or run only `definitions` and `task` (25 sessions).**

For the `bwork` arm, also run `definitions bwork`, `task bwork` and `snapshot bwork` each round, with `BWORK=<path to a c32254a bwork> BWORK_BRIDGE=<socket>` set, a throwaway Chrome profile that has that commit's `extension/` loaded unpacked, `bwork bridge install --profile <that profile>`, and `127.0.0.1:8765` added in the popup. Never load it in the owner's profile.

## The exact prompts

All arms: model `claude-sonnet-5-6`, system prompt "You operate a web browser with the tools given. Do exactly what the task asks and no more.", no settings, `CLAUDE.md`, memory or built-in tools, at most 30 turns.

- task: `Open http://127.0.0.1:8765/order and place an order for the name "Ada Lovelace", the email ada@example.com and the plan Pro. Then reply with only the order code shown on the result page.`
- definitions: `Reply with OK and nothing else.` The browser tools cost the difference between an arm and `none`.
- snapshot: `Open http://127.0.0.1:8765/ and read the page's accessibility tree once, with read_page, browser_snapshot or tab_snapshot, whichever you have. Then reply with only OK.` The script then counts what that tree costs when pasted into a prompt.

A task run passes only if the server received exactly one order with the plan Pro and the reply holds its code.

## What is recorded

Each line of `results.jsonl`: pass or fail, wall seconds of the whole `claude` command (the figure to compare), Claude Code's own and API milliseconds, turns, each tool call with its time and result size, input tokens in total and split into uncached, cache write and cache read, output tokens, cost at list price (not charged on a subscription), Claude Code and Chrome versions, machine, load.

`node run.mjs summary` prints medians and ranges.

## If no tools appear

The Chrome arm has not been tried; it was written without Chrome access. If the script says no browser tools were offered, run again with `STRICT=0`, then with `STRICT=0 BUILTIN_TOOLS=ToolSearch`. Use whatever works for **every** arm, and say which in your report. With `ToolSearch`, tool definitions load on demand and the `definitions` figure no longer counts them: say so.

A run stopped by a permission prompt or by someone touching the Mac is not a result: remove its line and say how many you removed.

## Send back

`results.jsonl`, the `snapshots/` folder, the window size, the extension version, and anything that went wrong. Do not send screenshots of the owner's browser or anything from their tabs.
