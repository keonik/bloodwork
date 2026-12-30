---
status: accepted
summary: Each parallel worker has its own browser, and the next test's context is built while the current one runs.
governs:
  - src/runner.blood
  - src/spare.blood
---

# A browser per worker, and the next context built ahead

One browser process creates contexts one at a time, so workers sharing a browser do not scale: a worker given no warm browser launches its own. Creating a context costs tens of milliseconds, nearly all of it Chrome starting a renderer.

## Rules

- `prepare_spare` asks for the next context early, and its replies are collected as `Tab.read` reads other messages.
- `close_page` drops a context without waiting for Chrome to finish tearing it down.
