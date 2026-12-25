# Bloodwork

> A stupidly fast way to find out your website is broken.

A browser test driver written in [Blood](https://github.com/anomalyco/blood). One 2 MB binary (`bwork`), no Node.

## Vision

Run browser tests near instantly, using whatever browser is already on the machine. When there is none, fall back to a headless Blood engine (the Marrow HTML parser and DOM). Let an agent drive it and write the tests. Record what happened well enough to show a person, for `/prove-it` and `/product-demo`, with Bloodshot.

Speed comes first, and every speed claim here has a measured number beside it.

## Use it

```sh
blood build bloodwork.main -o build/bwork
node examples/serve.mjs &                        # demo site on 127.0.0.1:8765
build/bwork serve &                              # optional: a warm browser
build/bwork test --base http://127.0.0.1:8765 -j 4 examples/smoke.bwork
build/bwork test --base http://127.0.0.1:8765 --shot build/video examples/smoke.bwork
build/bwork record http://127.0.0.1:8765 -o mine.bwork
build/bwork mcp --base http://127.0.0.1:8765     # for agents
build/bwork stop
```

A test file is one action per line. Lines above the first `test` run before each test.

```text
goto /
test "sign in shows a welcome"
  fill #email ada@example.com
  select #plan Pro
  click "text=Sign in"
  expect text #welcome "Welcome ada@example.com (pro)"
```

Selectors are CSS, `text=Visible text`, or `ref=N` from a snapshot. Actions: `goto`, `click`, `fill`, `type`, `press`, `select`, `wait` (selector, milliseconds or `networkidle`), `expect` (`text`, `visible`, `hidden`, `url`, `title`, `js`), `eval`, `screenshot`, `snapshot`, `console`, `network`, `download`. Every action waits for its element; nothing needs a sleep.

## Architecture

```text
 test file ─┐
 JSON-RPC  ─┤→ Cmd {verb, args} → Page.perform ─┬─ Chrome/Edge/Brave/Chromium: DevTools over one websocket
 MCP tool  ─┤      (backend.blood)              ├─ Safari: WebDriver via safaridriver
 recording ─┘                                   └─ headless: stub for Marrow
```

- **One shape for an action.** A test line, an RPC call, an MCP tool call and a recorded step are all a `Cmd`, so codegen is just printing the log.
- **One websocket per worker.** Each parallel worker has its own DevTools connection and a fresh browser context per test, with no shared demultiplexer.
- **Waiting happens in the page.** A `MutationObserver` resolves the moment the element or text appears, so there is no polling round trip.
- **The daemon** (`serve`) keeps a browser warm on a unix socket (mode 0600). `bwork test` asks it for the browser's address and drives the browser directly; other clients send `act {verb, args, base}`, `session.test {name}`, `session.close` or `shutdown` as newline-delimited JSON-RPC 2.0, and each connection gets its own isolated context.
- **The seam for Marrow.** Blood traits are pure, so `Page` is a struct tagged by engine and not a trait object. The headless engine adds its state and one `perform(Cmd)`. From Marrow it needs: parse bytes to a document, `querySelector`, text and attribute reads, form-control state, and a role/name walk for `snapshot`. It will not run page scripts.

## Benchmarks

BENCH_TABLE

## What works per browser

| | Chrome | Edge, Brave, Chromium | Safari | headless (Marrow) |
|---|---|---|---|---|
| Status | tested | same code path, not installed here, untested | written, **untested**: automation is off | stub |
| Isolation per test | browser context | browser context | new WebDriver session, serial only | |
| goto, click, fill, type, press, select, expect, eval | yes | expected | implemented | |
| screenshot (page, element) | yes | expected | implemented | |
| snapshot | real accessibility tree with `ref=N` | expected | DOM approximation, no refs | |
| console, network, networkidle, download | yes | expected | no (WebDriver has none) | |
| record, Bloodshot video | yes | expected | no | |

To enable Safari, the owner runs once: `sudo safaridriver --enable`.

## Agents

`bwork mcp` speaks MCP on stdio: `browser_goto`, `browser_snapshot`, `browser_click`, `browser_fill` and the rest, plus `browser_save_test`, `bloodshot_start` and `bloodshot_stop`. It uses the daemon's browser when one is running. A click on `ref=N` is saved to the test file as a stable selector.

`bwork record URL -o FILE` opens a window and writes your clicks, edits and Enter presses as a test. Ctrl-C or closing the window ends it.

## Bloodshot (recording)

Off unless you ask (`--shot DIR`). Screencast frames are piped to ffmpeg (`h264_videotoolbox`) at a constant 30 fps as they arrive. The pointer is a red ring drawn in the page, so it is in the frames; `--pace` (default 300 ms) holds after each move so a viewer can follow. Each step becomes an MP4 chapter and a line in a `.vtt` beside the video.

**Safari, design only.** WebDriver has no screencast, so it would take ScreenCaptureKit: a small Objective-C helper (or `pkg/objc`) that finds the Safari window with `SCShareableContent`, streams it through `SCStream` with an `SCContentFilter` for that window, and feeds `CVPixelBuffer`s to `AVAssetWriter` for hardware encoding. It needs the Screen Recording permission, a real (not headless) window that stays unobscured enough to render, and the same in-page pointer and step marks used here.

## Rough edges

ROUGH

## v1

- Firefox over WebDriver BiDi, and Safari's BiDi when it carries enough.
- The headless Blood backend, once Marrow lands.
- A trace viewer: per-step screenshot, DOM, console and network, in one red-on-black HTML file.
- Presentation polish for `/prove-it` and `/product-demo`: burned-in captions, title cards, zoom to the target, trimmed dead time.
- Prewarmed contexts in the daemon, to hide the context-creation cost.
