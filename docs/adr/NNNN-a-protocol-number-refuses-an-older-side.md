---
status: accepted
summary: The extension and bwork exchange a protocol number, and a side too old for the other is refused before any call is passed on.
governs:
  - src/bridge.blood
  - extension/background.js
---

# A protocol number refuses an older side

Chrome updates a store extension by itself and `bwork` is updated by hand, so the two drift. An unknown tool is refused, but an unknown argument is ignored: an extension from before `own` let small mode click in a tab the person had taken over. A version comparison would refuse every harmless difference.

## Rules

- `PROTOCOL` goes up, on both sides, only when an older other side would do something wrong rather than refuse.
- No number counts as older, also when a call arrives before the host has said anything.
- `pass_on` refuses an older extension, and a caller whose number is not the host's. `bridge_call` asks an unknown host for its number before sending a call.
- `mismatch` refuses a host below `OLDEST`. Raise `OLDEST` only when serving that host is unsafe.
- Publish the extension first, let Chrome roll it out, then release `bwork`.
