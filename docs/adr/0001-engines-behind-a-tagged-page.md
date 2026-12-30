---
status: accepted
summary: Engines sit behind Page, a struct tagged by Kind, not behind a trait object.
governs:
  - src/backend.blood
  - src/browser.blood
  - src/runner.blood
  - src/session.blood
---

# Engines sit behind a tagged `Page` struct

Blood traits are pure, and `match` cannot hand out a mutable payload, so the seam between the driver API and the engines is the struct `Page`: `kind` picks the engine and its state sits in the matching field. A trait object, the usual answer, is not available.

## Rules

- An engine is added as a `Kind`, a field on `Page` and a `perform`.
- `Page.tabs` holds exactly one `Tab` for `Kind.Cdp`, else it is empty.
- `Page.web` holds exactly one `Web` for `Kind.Headless`, else it is empty.
