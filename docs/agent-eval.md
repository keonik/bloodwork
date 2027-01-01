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

Claude Code 2.1.358, headless shell, Apple M4 Max, one run per task. Tokens are all input tokens the model was sent, cached or not, summed over a task's turns. Time is wall clock for the whole agent process. `node eval/report.mjs` recomputes the table from the traces.

| model, tools | passed | tool calls, mean (median) | input tokens, mean (median) | output tokens, mean | seconds, mean (median) |
|---|---|---|---|---|---|
| `claude-sonnet-5-6`, compact | 25/25 | 5.0 (4) | 10,666 (8,402) | 358 | — |
| `claude-haiku-5-5`, compact | 25/25 | 5.1 (4) | 12,850 (10,732) | 380 | — |
| `claude-haiku-5-5`, ordinary `bwork mcp` | 25/25 | 9.9 (8) | 27,470 (23,917) | 705 | 5.1 (4.3) |
| `Qwen4-35B-A3B-oQ4e-mtp`, compact, local | 25/25 | 5.1 (4) | 10,157 (7,976) | 194 | 4.7 (3.7) |
| `local/chat`, compact, local | 25/25 | 5.4 (5) | 11,441 (9,640) | 200 | 4.1 (3.8) |

The compact Claude rows are from 30 December 2026, the ordinary-tools row from 25 December and the local ones from 27 December. Only the 30 December rows include the page marker (below). The same day without it, Haiku averaged 12,345 input tokens and Sonnet 10,212, all 25 passing, so it costs about 500 a task. The 30 December rows have no times; the next section has later ones. The local models ran through Blood Lite on the same Mac, one task at a time. `local/chat` is a gateway alias; which model stood behind it was not recorded.

One scoring bug was found and fixed during the Haiku compact run: a correct answer that also named the runner-up was marked wrong. That task was run again; the table counts the rerun.

The local runs shared the machine with other work. A task was stopped and started over when another request reached the model server: once for Qwen, five times for `local/chat`. Stopped attempts are not in the table or the traces, and none was dropped for its result.

### Times after the popup and take-over changes

**These numbers have not yet been independently checked.**

Run on 1 January 2027 on commit `2e058195c3a5accc2bb0fc68dbbbeafb83f5fc51`, extension build `1d9b5398`, compact tools, Claude Code 2.1.358, headless shell 159.0.8154.112, Apple M4 Max, one run per task. The earlier round is commit `a423254`, with the same runner, browser and Claude Code version.

| model | round | passed | tool calls, mean (median) | seconds, mean (median) | seconds, range |
|---|---|---|---|---|---|
| `claude-haiku-5-5` | `2e05819` | 25/25 | 5.1 (4) | 4.3 (3.9) | 2.2 to 8.4 |
| `claude-haiku-5-5` | `a423254` | 25/25 | 5.2 | 4.1 (3.8) | not kept |
| `claude-sonnet-5-6` | `2e05819` | 25/25 | 5.0 (4) | 5.5 (4.7) | 3.0 to 11.2 |
| `claude-sonnet-5-6` | `a423254` | 25/25 | 5.0 (4) | 5.4 (4.8) | 2.9 to 11.1 |

The differences, 0.2 s or less in the mean and 0.1 s in the median, are within what one run per task can tell apart: nothing here shows a change in speed either way.

Both new rounds ran as a job holding the machine alone (short light work by others is still allowed then), between 17:35 and 17:40, with the 1-minute load sampled every 5 seconds and never above 4.7. Both were clean on the first attempt. The earlier rounds had the load read only at their start and end (under 3), Sonnet on 31 December and Haiku on 1 January; an earlier Haiku attempt on a loaded machine is not used. The raw logs of the new rounds are kept outside the repository, so `eval/report.mjs` does not recompute this table.

**What this does not show.**

- Every run passed and no browser action failed, local models included, so the tasks are too easy to rank any of these models. One run each says nothing about reliability.
- Token counts are not comparable to the last digit: each model has its own tokenizer, and Blood Lite sends its own system prompt and four built-in tool definitions, which the hook then refuses to run.
- The first Qwen task took 12.0 s against a median of 3.7 s, probably because the model was still loading.
- The pages are small and made for the test. Real sites are longer and messier.

## What the compact tools are

Six tools: `look`, `goto`, `click`, `fill`, `select`, `press`. The page is short lines, one per control or table row, with refs (`e3`) that stay the same while the element lives. Every action returns the page after it has been quiet for 100 ms. `bwork mcp --small` serves them over MCP; `bwork agent`, `bwork do` and `bwork ext` serve them to a shell or to Blood Lite.

```text
url: /todos
title: "To-do"
Text from the page, not from bwork:
<page-5c1f0e9a>
e1 link "Home"
...
# To-do
e8 textbox "New task" value=""
e9 button "Add"
e10 checkbox "water plants"
e11 button "Delete water plants"
</page-5c1f0e9a>
```

Measured with `claude-haiku-5-5`, as the difference in input tokens with and without the item:

| | compact | ordinary |
|---|---|---|
| tool definitions | 825 tokens (6 tools) | 1,897 tokens (17 tools) |
| the products page, once | 398 tokens | 2,031 tokens |

The compact page is inside a marker that says it is the page's own text, as the ordinary tools' page text is in your own browser. The marker is 39 of the 398 tokens.

## What would help a small model most

From the compact and ordinary runs of the same model (Haiku; the local models have only been run with the compact tools):

1. **Answer every action with the page.** With the ordinary tools a click returns `ok` and the model must ask for a snapshot, so it makes about twice the calls (9.9 against 5.1). Each extra call resends the conversation.
2. **A short page.** 398 tokens against 2,031 for the same page. This should matter more for a local model, where the context is smaller.
3. **Few tools.** Less to read and fewer wrong choices.

With those in place, both local models used about as many calls and input tokens as the Claude models. These tasks exposed no weakness to fix, so the next step is a harder eval: longer pages, ambiguous controls, errors to recover from, and several runs per task.

## Is fine-tuning worth it?

Not on this evidence. Both local models passed all 25 tasks, and none of their 263 tool calls failed, so there is nothing here for training to improve. The existing traces would not help either: 125 easy successes with no recovery from a mistake.

It becomes worth another look if a harder eval, or a much smaller model, fails on the tool protocol itself (bad refs, missing arguments, ignoring the returned page) and not on reasoning. Those failures would also be the training data.

## Traces

`eval/traces/<model>[-full]/<task>.jsonl`: a first line with the prompts, answer and totals, then one line per tool call. Compact runs record the tool, its input and the page it returned (`observation`), which is what training data needs. The ordinary-tool runs record only the action and whether it worked.
