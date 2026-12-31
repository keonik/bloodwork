---
status: accepted
summary: Every bridge call ends within a time limit, and nothing waits on a page that cannot answer.
governs:
  - extension/background.js
---

# No bridge call is left unanswered

The native pipe serves one call at a time, so a call that never answers stops all of them. `serve` ends every call after 60 s (120 s for `tab_upload`) whatever else it waits on, and `limited` ends a tab's calls when anything asked of DevTools goes unanswered for 10 s (30 s for a navigation, which is rightly answered only once the server is).

## Rules

- `release` detaches all tabs at once, so a page that does not answer delays no other.
- Nothing asked of a hidden page waits for its timers or its next frame, which Chrome slows down or holds back: `drawing` makes frames while something waits for one, and `NAP` counts time by messages.
- A page in view pays nothing for that: `CLICKABLE` says `UNDRAWN` if the page is hidden or makes no frame within `STALLED` ms, and only then is anything drawn for aiming.
- A tab under a dialog keeps its border: it cannot be asked anything.
- `tab_close` watches for dialogs first, since closing can raise `beforeunload`, and closes a page that does not answer all the same.
- A reply for a browser end that has gone is dropped.
