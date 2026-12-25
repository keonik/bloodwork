# Agent eval

Can a small model drive a browser with `bwork`? 25 tasks on a local shop site, scored from the site's state and the final answer, never from the agent's own claim of success.

## Running it

```sh
blood build bloodwork.main -o build/bwork
build/bwork install headless-shell
node eval/run.mjs claude haiku              # compact tools, through `claude -p`
node eval/run.mjs claude-full haiku         # the ordinary `bwork mcp` tools, to compare
BLOOD_LITE_BASE_URL=... BLOOD_LITE_API_KEY=... node eval/run.mjs lite MODEL   # through Blood Lite
```

`BWORK_EVAL_BROWSER` picks the browser (default `headless-shell`), `BLOOD_LITE` the Blood Lite binary. `--only id,id` runs some tasks. Each task gets a fresh server, a fresh browser and an empty working directory.

- **Tasks** (`eval/tasks.mjs`): reading a price, counting and comparing rows of a table, finding text behind links, search, a contact form, logging in and changing settings, a wrong password, cart edits, a three-page checkout, and a to-do list that renders in JavaScript.
- **Isolation.** Claude gets only the browser tools (no built-in tools, no user settings or memory). Blood Lite runs with a temporary home, so your settings are neither read nor changed, and a hook (`eval/guard.mjs`) refuses every tool but the browser's.

## Results

25 December 2026, Claude Code 2.1.358, headless shell, Apple M4 Max, one run per task. Tokens are all input tokens the model was sent, cached or not, summed over a task's turns. Time is wall clock for the whole agent process.

| model, tools | passed | tool calls, mean (median) | input tokens, mean (median) | output tokens, mean | seconds, mean (median) |
|---|---|---|---|---|---|
| `claude-sonnet-5-6`, compact | 25/25 | 5.0 (4) | 9,973 (8,159) | 355 | 5.2 (4.8) |
| `claude-haiku-5-5`, compact | 25/25 | 5.1 (4) | 12,522 (10,320) | 384 | 4.3 (3.8) |
| `claude-haiku-5-5`, ordinary `bwork mcp` | 25/25 | 9.9 (8) | 27,470 (23,917) | 705 | 5.1 (4.3) |
| local models through Blood Lite | **not run, waiting on key approval** | | | | |

One scoring bug was found and fixed during the Haiku compact run: a correct answer that also named the runner-up was marked wrong. That task was run again; the table counts the rerun.

**What this does not show.** Every run passed and no tool call failed, so these tasks are too easy to rank Claude models, and one run each says nothing about reliability. They are sized for models that are much weaker. The pages are small and made for the test.

## What the compact tools are

Six tools: `look`, `goto`, `click`, `fill`, `select`, `press`. The page is short lines, one per control or table row, with refs (`e3`) that stay the same while the element lives. Every action returns the page after it has been quiet for 100 ms. `bwork mcp --small` serves them over MCP; `bwork agent`, `bwork do` and `bwork ext` serve them to a shell or to Blood Lite.

```text
url: /todos
title: To-do
e1 link "Home"
...
# To-do
e8 textbox "New task" value=""
e9 button "Add"
e10 checkbox "water plants"
e11 button "Delete water plants"
```

Measured with `claude-haiku-5-5`, as the difference in input tokens with and without the item:

| | compact | ordinary |
|---|---|---|
| tool definitions | 825 tokens (6 tools) | 1,897 tokens (17 tools) |
| the products page, once | 358 tokens | 2,031 tokens |

## What would help a small model most

From the compact and ordinary runs of the same model:

1. **Answer every action with the page.** With the ordinary tools a click returns `ok` and the model must ask for a snapshot, so it makes about twice the calls (9.9 against 5.1). Each extra call resends the conversation.
2. **A short page.** 358 tokens against 2,031 for the same page. This matters more for a local model, where the context is smaller and reading it is the slow part.
3. **Few tools.** Less to read and fewer wrong choices.

Still to find out, and only a local run can: which mistakes weak models make here (wrong ref, stopping early, claiming success without doing the thing). The traces record each of them.

## Is fine-tuning worth it?

Not decided, because no local model has been run. What exists so far: 75 traces of about 500 tool calls, all from Claude and all successful. That is far too little to train on, and it shows no recovery from mistakes. It would become worth a try if a local model fails often on the tool protocol itself (bad refs, missing arguments, not looking at the result) rather than on reasoning; generating more tasks and traces is cheap (about 5 s each).

## Traces

`eval/traces/<model>[-full]/<task>.jsonl`: a first line with the prompts, answer and totals, then one line per tool call. Compact runs record the tool, its input and the page it returned (`observation`), which is what training data needs. The ordinary-tool runs record only the action and whether it worked.
