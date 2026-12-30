---
type: decision
summary: "Which example files must stay runnable on which engine."
status: active
date: 2026-12-30
---

# What the example suites are held to

As of 2026-12-30 at `keonik/bloodwork@0dd673e`.

- 2026-12-30: `examples/core.bwork` uses only actions every backend has, so it runs on Safari too.
- 2026-12-30: `examples/static.bwork` tests server-rendered pages, so it runs headless and in a browser alike.
