---
type: decision
summary: "Env lists its services instead of using std.sys.Host."
status: active
date: 2026-12-30
---

# `Env` is spelled out

- 2026-12-30: the `Env` bundle in `src/util.blood` lists what a driver action needs from the machine, instead of using `std.sys.Host`, so that only shareable services cross into parallel test workers. As of `keonik/bloodwork@0dd673e`.
