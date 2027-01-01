---
type: playbook
summary: "How to run the bench scripts, what each needs, and the traps they are written around."
status: active
date: 2026-12-30
---

# Running the benches

As of 2026-12-30 at `keonik/bloodwork@0dd673e`. All run from the repo root after `blood build bloodwork.main -o build/bwork`. `bench/run.sh` reproduces the README's numbers. The eval has its own instructions in [docs/agent-eval.md](../docs/agent-eval.md).

## What each needs

| Script | Does | Also needs |
|---|---|---|
| `bench/run.sh` | every benchmark against Playwright and Puppeteer, installed under `/tmp` and removed | |
| `bench/suite100.sh` | 100 tests over five app flows, against `@playwright/test`, same browser binary; installs Playwright under `/tmp` and removes it | `bwork install headless-shell` |
| `bench/static.sh` | the headless engine against headless Chrome on server-rendered pages | `bwork install headless-shell` |
| `bench/blood-browser.sh` | Blood Browser against Chrome and the headless shell: suites, time, peak memory | `bwork install blood-browser` and `headless-shell` |
| `bench/arguments-test.mjs` | wrong and extra arguments over the command line and MCP, `--help`, `--version` | Node 22+, no browser |
| `bench/bridge-test.mjs` | the extension, native host and agent tools, end to end | `bwork install chromium`, Node 22+ |
| `bench/race-test.mjs` | a listed page leaving for an unlisted one mid-call | what `bridge-test.mjs` needs |
| `bench/guard-test.mjs` | an agent's tab held to the list wherever a page tries to send it | what `bridge-test.mjs` needs |
| `bench/holder-test.mjs` | one browser or profile having the bridge at a time | what `bridge-test.mjs` needs |
| `bench/protocol-test.mjs` | an extension or a `bwork` too old for the other refused | what `bridge-test.mjs` needs |
| `bench/store-test.mjs` | the store zip, unpacked, beside the unpacked copy, and tabs whose address Chrome hides | what `bridge-test.mjs` needs, `openssl` |
| `bench/popup-test.mjs` | the popup, and that `extension/` is stamped with its build | what `bridge-test.mjs` needs |
| `bench/icon-test.mjs` | the dot on the toolbar icon in every state, after a restarted worker and after Cancel | what `bridge-test.mjs` needs |
| `bench/upload-test.mjs` | files from the upload folder, and every way out of it refused | what `bridge-test.mjs` needs |
| `bench/steps-test.mjs` | several steps in one call | what `bridge-test.mjs` needs |
| `bench/engine-test.mjs [bwork]` | only `--browser blood-browser` picks Blood Browser | `bwork install blood-browser`, Chrome or Chromium, Node 22+ |
| `bench/orphan-test.mjs [bwork]` | a `bwork` killed while its browser starts takes the browser with it | `bwork install headless-shell` |
| `bench/gen-suite100.mjs OUTDIR` | writes the same 100 tests for both tools | |
| `bench/baseline.mjs playwright\|puppeteer ops\|suite\|one BASE [workers] [executable\|bundled]` | what `bwork bench` and `suite50.bwork` do, in the other tools | run by `run.sh` |

`race-test.mjs` reads `ROUNDS` (per delay, default 10), `TOOLS=tab_click,...` and `ONLY=timed,stepped,inside,back,worker,frame`.

`protocol-test.mjs` reads `ONLY=same,unheeded,unnumbered,older,newer,dropped,oldhost`, `BWORK` and `EXTENSION`.

## Traps

- 2026-12-30: branded Chrome no longer loads unpacked extensions from the command line, so the bridge tests use a downloaded Chromium.
- 2026-12-30: the tests signal only processes they started. `orphan-test.mjs` runs the browser through a script that records its own PID, and `bridge-test.mjs` looks for native hosts only among its browser's children. Nothing is looked up or killed by name.
- 2026-12-30: the example server takes port 0, so a run can never measure somebody else's server.
- 2026-12-30: time and memory are separate runs (`measure.py`), because sampling with `ps` slows what it times; `ps` sampling also misses a process as short-lived as the headless engine, so `static.sh` uses `/usr/bin/time -l`.
- 2026-12-30: a page may only raise `beforeunload` once it has been used, so a check for it clicks first.
- 2026-12-30: without `cache-control: no-store` a page may be kept for back and forward; `race-test.mjs` relies on both cases.
- 2026-12-30: in the frame pass of `race-test.mjs`, focus the listed page moves into its own frame is the page's doing, not a leak.
- 2026-12-30: SIGTERM stops `eval/run.mjs` cleanly: the task it was on leaves nothing behind, so `--only` can redo it.
- 2026-12-30: Blood Lite's event stream carries no token counts, so `eval/run.mjs` reads them through a loopback pass-through to the model server, which forwards headers as they are and keeps none.
