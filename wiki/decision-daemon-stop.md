---
type: decision
summary: "A broken signal watcher stops the daemon."
status: active
date: 2026-12-30
---

# A broken signal watcher counts as a stop signal

- 2026-12-30: `signalled` in `src/daemon.blood` answers true when waiting on the watcher fails, so the daemon stops its browsers rather than running with no way to be told to stop. As of `keonik/bloodwork@0dd673e`.
