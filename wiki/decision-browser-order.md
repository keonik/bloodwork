---
type: decision
summary: "Which browser is found first, and which paths are not searched."
status: active
date: 2026-12-30
---

# Which browser is found

As of 2026-12-30 at `keonik/bloodwork@0dd673e`, in `src/browser.blood`. That `auto` never picks Safari or Blood Browser is pinned by tests.

- 2026-12-30: browsers `bwork install` fetched come after anything the system already has.
- 2026-12-30: looking for `blood-browser` on `PATH` skips relative entries, which would run whatever the current directory holds.
