---
status: accepted
summary: The extension decides what an agent may see or touch; the native host relays, and itself enforces the upload folder.
governs:
  - src/arguments.blood
  - src/bridge.blood
  - src/main.blood
  - src/upload.blood
  - src/upload_tests.blood
  - extension/**
---

# The extension decides, and the host relays and guards the upload folder

`bwork` reaches the browser a person already uses through an extension, with this binary as its native messaging host. Chrome starts the host and agents reach it on a unix socket. What may be touched is decided inside the extension, so that the allow list sits where an agent cannot go round it. [docs/real-browser.md](../real-browser.md) is the user's account.

## Rules

- `bridge_socket` is under the home directory, not `/tmp`, because whoever can connect can drive the browser.
- Chrome starts the host with the calling extension's origin as its argument, which is how `run` in `main.blood` knows to be the host.
- `wait_for` keeps reading the browser's pipe while it waits on an agent: that is how the host learns the browser is gone.
- `ask_extension` matches replies by `id`, skipping anything left over from a client that went away.
- A client that went away badly does not stop `bridge_host` serving the others.
- `allowed_origins` names the unpacked copy's id and, once known, the store copy's. Nothing at run time can add another.
- `settings` counts the bridge as off until `agreed` holds the current `AGREEMENT`, however `enabled` was written. Raise `AGREEMENT` when the popup's sentence about page content changes meaning.
- `handOver` runs whenever `enabled` goes off, by the popup or by Cancel on Chrome's bar: no tab, group or window is the agent's afterwards, so switching on again gives it nothing back.
- `bridge_host` holds a lock, so one browser or profile has the bridge at a time; a second host says `held` and leaves.
- `call_only` passes on only the `id`, `tool` and `args` of an agent's request, so an agent cannot speak to the extension as the host does.
- `check_arguments` refuses a name a tool does not take before the call leaves `bwork`. In MCP, only `arguments` is checked, and names starting with `_` are left to the client.
- Files are the exception to relaying, because an extension cannot read them. The popup picks the folder and the extension asks for a file; the host decides whether the folder may be used (`check_folder`) and whether the name stays inside it (`open_upload`), and reads the bytes.
- `open_upload` opens the folder and checks it is still the one picked, then walks the name from there one part at a time, following no link and taking nothing hidden. A name that breaks a rule is answered like a file that is not there.
