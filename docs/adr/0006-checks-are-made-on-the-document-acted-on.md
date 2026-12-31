---
status: accepted
summary: The extension checks the allow list and the settings on the document a tool acts on, at the moment it acts.
governs:
  - extension/background.js
---

# Every read and input is checked against the document it acts on

A page can send itself elsewhere at any moment, so the check `target` makes when a call begins says nothing about later. What a tool reads or acts on is checked as a document, by its own address. Input goes to the tab, not to a document, so `held` holds every navigation while input is sent, which keeps the checked document in place.

## Rules

- `script` runs in an isolated world, out of reach of the page's scripts, and checks its own address in the same turn as what it does. `allowed` is sent there as source, so it uses nothing from outside itself.
- `looking` keeps what DevTools reads itself only if the same listed document was there before and after.
- `held` bypasses service workers, which would answer a navigation out of its sight; disabling the domain lifts the bypass. While one is held, input still arrives but whatever asks the page waits, so it is bounded by `within`, where running out of time means the page has started to leave. `entry` asks the browser instead, which answers held or not.
- `forget` clears the agent tab's history when any entry is off the list: a page kept for back and forward returns with no request.
- A click on a hidden page is aimed only after `draw`: a tab that has never been drawn is laid out at another zoom until then. A point outside the view, or a layout width that changed since aiming, presses nothing.
- A refusal because the page changed names the check that made it (document, address, history, layout width, or no answer in time) and nothing from the page.
- The pointer's target is checked again after the move, since hovering can put something else under it.
- Text goes to whatever has focus, so the target must hold it, checked on the element itself. A background window holds back focus events until input arrives, so focus is checked again afterwards; only a move into a frame fails the call.
- `live` rereads the settings right before input and before a result, and refuses once a call has been answered. `revise` ends running calls on switch-off first, waiting on nothing. Listeners that waited recheck before acting.
- Cancel on Chrome's "is debugging this browser" bar switches the bridge off.
