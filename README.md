# Bloodwork

> A stupidly fast way to find out your website is broken.

A browser test driver written in [Blood](https://github.com/anomalyco/blood). One 2 MB binary (`bwork`), no Node.

## Vision

Run browser tests near instantly, using whatever browser is already on the machine. When there is none, fetch one with `bwork install`, or run server-rendered pages on the built-in headless engine (HTTP and the [Marrow](https://github.com/keonik/marrow) HTML parser and DOM). Let an agent drive it and write the tests. Record what happened well enough to show a person, with Bloodshot.

Speed comes first, and every speed claim here has a measured number beside it.

## Use it

Needs the [Blood](https://github.com/anomalyco/blood) toolchain (0.0.22) to build. The example server uses Node, and recording needs `ffmpeg` on `PATH` with `h264_videotoolbox` (macOS). Everything here has only been run on an Apple silicon Mac.

```sh
blood build bloodwork.main -o build/bwork
node examples/serve.mjs &                        # demo site on 127.0.0.1:8765
build/bwork serve &                              # optional: warm browsers
build/bwork test --base http://127.0.0.1:8765 -j 4 examples/smoke.bwork
build/bwork test --base http://127.0.0.1:8765 --shot build/video examples/smoke.bwork
build/bwork record http://127.0.0.1:8765 -o mine.bwork
build/bwork mcp --base http://127.0.0.1:8765     # for agents
build/bwork install chromium                     # no Chrome? fetch one (or headless-shell)
build/bwork test --browser headless --base http://127.0.0.1:8765 examples/static.bwork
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
 recording ─┘                                   └─ headless: HTTP, cookies, forms, Marrow DOM
```

- **One shape for an action.** A test line, an RPC call, an MCP tool call and a recorded step are all a `Cmd`, so codegen is just printing the log.
- **One browser and websocket per worker.** A fresh browser context per test, no shared demultiplexer, and the next context is built while the current test runs.
- **Waiting happens in the page.** A `MutationObserver` resolves the moment the element or text appears, so there is no polling round trip.
- **The daemon** (`serve`) keeps browsers warm on a unix socket (mode 0600). `bwork test` asks it for the browsers' addresses and drives them directly; other clients send `act {verb, args, base}`, `session.test {name}`, `session.close` or `shutdown` as newline-delimited JSON-RPC 2.0, and each connection gets its own isolated context.
- **The seam for Marrow.** Blood traits are pure, so `Page` is a struct tagged by engine and not a trait object. The headless engine adds its state and one `perform(Cmd)`. From Marrow it needs: parse bytes to a document, `querySelector`, text and attribute reads, form-control state, and a role/name walk for `snapshot`. It will not run page scripts.

## Benchmarks

Measured on 25 December 2026: Apple M4 Max (16 cores), macOS 27.3.1, Google Chrome 159, Playwright and Puppeteer current from npm, the same Chrome binary and the same local pages for all three. The machine was also running other work, so each section started only with the 5-minute load average under 6. Medians. `bench/run.sh` reproduces it all, installing the rivals under `/tmp` and removing them.

**Whole runs** (what you wait for)

| | bwork, cold | bwork, warm daemon | Playwright library | `@playwright/test` | Puppeteer |
|---|---|---|---|---|---|
| one test, new process | **341 ms** | | 643 ms | | 588 ms |
| 50 tests, 1 worker | 3.47 s | **3.34 s** | 6.32 s | 7.13 s | 8.37 s |
| 50 tests, 4 workers | 2.33 s | **1.41 s** | 4.63 s | 3.59 s | 4.32 s |

**Single operations** (inside one process, 50 rounds; launch 5 rounds)

| | bwork | Playwright | Puppeteer |
|---|---|---|---|
| cold launch to first page | 281 ms | 272 ms | 298 ms |
| close a context, open a new one, on demand | 60 ms | 59 ms | 55 ms |
| the same, prepared ahead by bwork | **under 0.05 ms** | | |
| navigate and assert on a heading | **4.8 ms** | 11.5 ms | 5.8 ms |
| click | **0.4 ms** | 33.4 ms | 50.2 ms |

**On Playwright's own headless shell** (what Playwright launches unless told otherwise; `bwork --browser PATH` drives it too)

| | bwork | Playwright |
|---|---|---|
| 50 tests, 4 workers, cold | **517 ms** | 1355 ms |
| cold launch to first page | 84 ms | 82 ms |
| context on demand | 23 ms | 24 ms |
| navigate and assert | **2.5 ms** | 8.9 ms |
| click | **0.3 ms** | 33.2 ms |

Read these with care:

- Launch and context creation are Chrome's cost, and all three tools pay the same. The driver's own CPU time for the 50-test suite is about 0.05 s.
- The suite wins come from preparing the next context while a test runs, one browser per parallel worker, and less protocol chatter.
- The click gap is not like for like. Playwright and Puppeteer wait for the element to hold still across animation frames; bwork checks that it is visible, enabled and not covered, then clicks. A moving target can be missed.
- One Chrome process creates contexts one at a time, so 4 workers sharing one browser were no faster than 1. That is why each worker gets its own, and the daemon keeps `-j` of them (default 4).
- The first launch of the freshly downloaded headless shell took about 1.2 s.

**Bloodshot's cost** (`--shot`, `--pace 0`, 50 tests)

| | recording off | recording on |
|---|---|---|
| 1 worker | 3.55 s | 15.4 s |
| 4 workers | 2.31 s | about 5.7 s (4 runs) |

That is roughly 240 ms more per test: an ffmpeg process to start, frames to encode, and a second pass to write chapters. Recording is off by default, and with `--pace` above 0 the video is deliberately slower still.

## Headless engine

`--browser headless`, and what `--browser auto` picks when no Chromium-family browser is found. No browser process: `bwork` sends the HTTP requests itself (cookies, redirects, TLS), parses with Marrow and acts on the DOM. A click follows a link, submits a form or toggles a control; `fill`, `type`, `select` and `press Enter` edit the form that gets sent. Each test has its own cookie jar and tests run in parallel. `--artifacts` saves the page's HTML on failure.

It runs no JavaScript. Where only a script could act, the action fails and says so (`use --browser chrome`), as do `eval`, `expect js` and `screenshot`. Also missing: stylesheets (only `hidden` and inline `style` hide an element), recording, file upload and multipart forms, `meta` refresh, web storage, form validation beyond `required` and a missing `@`. It dials IPv4 only, opens a new connection per request, and its HTTPS is Blood's own TLS, which has not been audited.

On server-rendered pages (`bench/static.sh`; 25 December 2026, Apple M4 Max, loopback, medians):

| | bwork headless | Chrome headless shell | Google Chrome, headless |
|---|---|---|---|
| one test, new process (n=9) | **3 ms** | 132 ms | 326 ms |
| 50 tests, 1 worker (n=3) | **20 ms** | 1.69 s | 4.43 s |
| 50 tests, 4 workers (n=3) | **11 ms** | 0.59 s | 2.40 s |
| peak memory, 1 test | **4 MB** | 239 MB | 620 MB |
| peak memory, 50 tests, 4 workers | **5 MB** | 1.2 GB | 3.5 GB |
| new isolated context | **under 0.05 ms** | 26 ms | 52 ms |
| navigate and assert | **0.1 ms** | 3.4 ms | 5.2 ms |

The pages are tiny, and headless fetches no stylesheets or images and lays nothing out: the gap is work it does not do, so it only holds for pages that do not need that work. Browser memory is the sum of resident memory over all its processes, which counts shared pages more than once.

## Downloaded Chromium

`bwork install chromium` fetches Google's Chrome for Testing into `~/.cache/bwork/browsers` (or `$BWORK_BROWSERS`), and `bwork install headless-shell` the smaller headless-only build. `auto` uses them after any system browser. The download goes through the system `curl`; Google publishes no checksums for these builds, so TLS is the integrity check.

| | system Chrome 159 | `chromium` 159.0.8154.112 | `headless-shell` 159.0.8154.112 |
|---|---|---|---|
| download / on disk | | 201 MB / 378 MB | 105 MB / 206 MB |
| install (one fast connection) | | 3.7 s | about 2.7 s |
| first test run after install, then again | | 1.87 s, 0.31 s | 1.26 s, 0.11 s |
| core actions and smoke suite, recording | pass | pass | pass |
| one test, new process | 351 ms | 317 ms | 103 ms |
| 50 tests, 1 worker | 3.88 s | 3.89 s | 1.25 s |
| 50 tests, 4 workers | 2.30 s | 1.92 s | 0.57 s |
| cold launch to first page | 246 ms | 229 ms | 90 ms |
| context on demand | 52 ms | 57 ms | 26 ms |
| navigate and assert | 5.2 ms | 4.5 ms | 3.4 ms |
| click | 0.3 ms | 0.4 ms | 0.3 ms |

## What works per browser

| | Chrome, downloaded `chromium` and `headless-shell` | Edge, Brave, Chromium | Safari | headless |
|---|---|---|---|---|
| Status | tested | same code path, not installed here, untested | tested on a **locked screen**, see below | tested, pages without JavaScript |
| Isolation per test | browser context | browser context | new WebDriver session, serial only | new document and cookie jar |
| goto, select, expect, eval | yes | expected | yes | yes, except `eval` and `expect js` |
| click, fill, type, press | yes | expected | yes, scripted while the window is hidden (not `isTrusted`); native path untested | links, forms and controls; `press` only Enter and Space |
| screenshot (page, element) | yes | expected | runs, but **black** while the screen is locked | no |
| snapshot | real accessibility tree with `ref=N` | expected | yes: DOM approximation, no refs | DOM roles with `ref=N` |
| console, network, networkidle, download | yes | expected | no (WebDriver has none) | `network` and `download` (links) |
| parallel tests (`-j`) | yes | expected | no: one session at a time | yes |
| warm daemon, MCP, bench | yes | expected | `bench` only | MCP and `bench` (no daemon needed) |
| record, Bloodshot video | yes | expected | no | no |

To enable Safari, run once: `sudo safaridriver --enable`.

### Safari, measured

25 December 2026, same Mac, **screen locked and display asleep**, so the automation window was `hidden`. `examples/core.bwork` (4 tests, only actions Safari supports) passes. The smoke suite does not run whole on Safari: it uses console, network and download.

| | Safari | Chrome |
|---|---|---|
| 50 tests, 1 worker, cold (3 runs, median) | 32.3 s (22.4 to 33.8) | 3.32 s |
| 50 tests, 4 workers, cold | not possible | 2.05 s |
| one test, new process | 0.72 s the first time, then about 10.9 s | about 0.30 s |
| fresh isolated context (Safari: new session) | 508 ms (p90 548, n=10) | 60 ms, under 0.05 ms prepared ahead |
| navigate and assert (n=50) | 6.5 ms | 3.9 ms |
| click (n=50) | 1.1 ms (scripted) | 0.2 ms |

- **One session at a time**, so Safari tests run serially and `-j` is ignored. A suite costs at least tests × session creation: most of each test (about 0.3 to 0.5 s) is opening and closing the session.
- **The 10 s** is safaridriver's: a new safaridriver process started soon after another one quit took 10.5 s to create its session, with `bwork` out of the picture. Sessions inside one process take about 0.5 s. Running several `bwork test` commands back to back pays it each time; one command with many files pays it once at most.
- **Hidden window.** safaridriver reports success for native clicks and drops them, and typed text sometimes loses a character. `bwork` checks `document.visibilityState` and, when hidden, clicks, types and presses from page script. That does not test what a user's input would do. Unlock the screen for native input, which has not been run yet.

## Agents

`bwork mcp` speaks MCP on stdio: `browser_goto`, `browser_snapshot`, `browser_click`, `browser_fill` and the rest, plus `browser_save_test`, `bloodshot_start` and `bloodshot_stop`. It uses the daemon's browser when one is running. A click on `ref=N` is saved to the test file as a stable selector.

`bwork record URL -o FILE` opens a window and writes your clicks, edits and Enter presses as a test. Ctrl-C or closing the window ends it.

## Your own browser

`bwork mcp --browser real` drives the Chrome you already use, with your sign-ins, through a small extension. Off until you switch it on, limited to the sites you list, in its own window. Setup and the security model: [docs/real-browser.md](docs/real-browser.md).

## Bloodshot (recording)

Off unless you ask (`--shot DIR`). Screencast frames are piped to ffmpeg (`h264_videotoolbox`) at a constant 30 fps as they arrive. The pointer is a red ring drawn in the page, so it is in the frames; `--pace` (default 300 ms) holds after each move so a viewer can follow. Each step becomes an MP4 chapter and a line in a `.vtt` beside the video.

**Safari cannot be recorded**, and `--shot` says so. WebDriver has no screencast. Stitching screenshots was tried: 30 frames took a median 1.1 s each (under 1 fps) and were black on the locked screen. The design, not built: it would take ScreenCaptureKit: a small Objective-C helper (or `pkg/objc`) that finds the Safari window with `SCShareableContent`, streams it through `SCStream` with an `SCContentFilter` for that window, and feeds `CVPixelBuffer`s to `AVAssetWriter` for hardware encoding. It needs the Screen Recording permission, a real (not headless) window that stays unobscured enough to render, and the same in-page pointer and step marks used here. It cannot capture a locked screen.

## Rough edges

- Selectors are CSS, `text=` and `ref=` only. No frames, no shadow DOM piercing, and `text=` picks the best match instead of refusing an ambiguous one.
- No popups or new tabs, no dialog handling (an `alert` will stall the test), no file upload, no request mocking, no saved login state.
- `wait networkidle` counts a `fetch` whose body the page never reads as still in flight, because Chrome does.
- One benchmark run with recording and 4 workers failed during a load spike from other work. Four reruns passed; the cause is not confirmed.
- Video step times come from when frames arrive, so very quick first steps collapse to 0:00 in the captions.
- `record` captures clicks, fills, selects and Enter. It misses typed URLs, other keys, uploads, and writes no `expect` lines.
- A `ref=` from a snapshot is stale after a navigation.
- On Safari, `bwork` has no `serve` or `mcp` support, and a `bwork` killed mid-run can leave safaridriver running with its session held.
- The browser is killed, not closed, because a graceful close took 2.2 s. If `bwork` itself is killed with `SIGKILL`, its browsers keep running, and profiles stay under `/tmp/bwork-$USER`.
- The daemon trusts anyone who can open its socket (mode 0600) and serves 16 connections at once. Agent sessions use its first browser.

## v1

- Firefox over WebDriver BiDi, and Safari's BiDi when it carries enough.
- JavaScript in the headless engine, if Blood gets an engine for it.
- A trace viewer: per-step screenshot, DOM, console and network, in one red-on-black HTML file.
- Presentation polish for demo videos: burned-in captions, title cards, zoom to the target, trimmed dead time.
- Prewarmed contexts in the daemon, to hide the context-creation cost.
