---
status: accepted
summary: A launched browser is watched from before it exists, and is killed by PID, never asked to close.
governs:
  - src/browser.blood
---

# The launched browser is watched from before it exists, and killed

A killed `bwork` cannot stop its browser, and clients do kill: an MCP host ends its server with a signal. So `launch_in` starts a shell that leaves a watcher behind and then becomes the browser (`exec`, same PID), leaving no moment when the browser runs unwatched.

## Rules

- The watcher (`WATCHED`) kills the browser and removes its profile if `bwork` goes first, ignores signals meant for the process group, and ends within a second of the browser.
- Only the PID this process started is ever signalled.
- `Browser.stop` kills instead of sending `Browser.close`: a graceful close takes about two seconds, the profile is thrown away, and Chrome's helper processes exit on their own when the parent goes.
- `launch_in` checks the binary exists first, because the shell would report a missing one only to the log.
