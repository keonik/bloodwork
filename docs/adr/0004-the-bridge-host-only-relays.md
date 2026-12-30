---
status: accepted
summary: The native messaging host only relays; what an agent may see or touch is decided inside the extension.
governs:
  - src/bridge.blood
  - src/main.blood
  - src/upload.blood
  - extension/**
---

# The bridge host only relays, and the extension decides

`bwork` reaches the browser a person already uses through an extension, with this binary as its native messaging host. Chrome starts the host and agents reach it on a unix socket. What may be touched is decided inside the extension, so that the allow list sits where an agent cannot go round it. [docs/real-browser.md](../real-browser.md) is the user's account.

## Rules

- `bridge_socket` is under the home directory, not `/tmp`, because whoever can connect can drive the browser.
- Chrome starts the host with the calling extension's origin as its argument, which is how `run` in `main.blood` knows to be the host.
- `wait_for` keeps reading the browser's pipe while it waits on an agent: that is how the host learns the browser is gone.
- `ask_extension` matches replies by `id`, skipping anything left over from a client that went away.
- A client that went away badly does not stop `bridge_host` serving the others.
- `bridge_host` holds a lock, so one browser or profile has the bridge at a time; a second host says `held` and leaves.
- Files are the one thing the host opens itself, because an extension cannot. It opens one only when the extension asks, by a path under the folder the person picked, with no hidden or linked part, and refuses if that folder is no longer the same one.
