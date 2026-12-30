---
type: problem
summary: "What safaridriver does that the Safari engine works around."
status: active
date: 2026-12-30
---

# safaridriver's habits

As of 2026-12-30 at `keonik/bloodwork@0dd673e`, in `src/safari.blood`. Measurements are in the README's Safari section.

- 2026-12-30: it allows one session at a time. Safari tests run serially, and `bench_safari` cannot prepare a session ahead.
- 2026-12-30: a page torn down by a navigation is reported with no message at all, so `SafariPage.stable` treats an empty message as a navigation and runs the script again.
- 2026-12-30: when its window is not on screen (locked Mac, sleeping display), it drops native clicks and some typed characters without an error. Then the page does the work itself: the same checks, but the events are not `isTrusted`.
