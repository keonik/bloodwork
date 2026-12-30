---
type: decision
summary: "What a small model gets back, and what is logged for codegen."
status: active
date: 2026-12-30
---

# What the agent surface answers, and what it logs

As of 2026-12-30 at `keonik/bloodwork@0dd673e`. The measurements are in [docs/agent-eval.md](../docs/agent-eval.md).

- 2026-12-30: the surface for small models is a few short tools, the page as short lines, and refs (`e3`) that stay the same while the element lives. Every action answers with the page it left.
- 2026-12-30: the answer is taken once the DOM has been quiet for 100 ms (`SETTLE_JS`), so it shows what the action did.
- 2026-12-30: after a `click` or `press` on Chromium, `Session.act` waits for the document to finish loading, because the agent reads the page next and the action may just have started a navigation.
- 2026-12-30: a model that writes `3` for `e3` means the ref, so `agent_tool` accepts it.
- 2026-12-30: an `eN` ref means nothing to a test file, so `Session.act` logs a selector that finds the element again, and `Session.trace_tool` takes its arguments from that log entry, not from the call.
