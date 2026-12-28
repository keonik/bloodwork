# Proposal: Blood Browser as a bwork engine

> A real browser, no Chrome, stupidly small.

Written 27 December 2026, before the build. It was approved and built the same day, pinned to 0.1.9 rather than the 0.1.6 assessed here; the [README](../README.md#blood-browser-experimental) says what it does now and has the current numbers.

## The short answer

- **Package:** [Blood Browser](https://github.com/context-dot-dev/blood-browser) by Context.dev, v0.1.6.
- **Support it now?** Yes, as an opt-in, experimental backend: `--browser blood-browser`. Not in `auto`, and not as a replacement for Marrow (now aloha-html).
- **Why it is cheap:** it speaks the Chrome DevTools Protocol and writes `DevToolsActivePort`. The unmodified `bwork` already drives it with `--browser /path/to/blood-browser`.

## Which package

| candidate | what it is | standing on 27 December |
|---|---|---|
| **context-dot-dev/blood-browser** | a whole headless browser: JavaScript, layout, paint, CDP, WebDriver, BiDi, MCP | 2,462 stars, 158 forks, released 25 December |
| [adonm/blood-web](https://github.com/adonm/blood-web) | ten engine libraries you can `blood pkg add`, Apache-2.0 | 1 star, 0 forks, started 24 December |

Blood Browser is the one people mean. The star count is the evidence; nobody has published a ruling. blood-web is closer to the word "package", and is the one to revisit if Bloodwork ever wants to link an engine in-process.

[The Blood registry](https://blood.supply/api/registry) lists 136 packages and no browser engine or DOM. The other GitHub hits for "blood browser" are forks, ports, front ends built on it, or unrelated.

## Assessment

**Licence.** MIT. Bundled parts keep their own terms: an OFL fallback font, Unicode data, an MPL-2.0 public suffix list file and others ([THIRD-PARTY.md](https://github.com/context-dot-dev/blood-browser/blob/main/THIRD-PARTY.md)). MIT works with Bloodwork under MIT or Apache-2.0 (Bloodwork's `LICENSE` file is MIT only today). Downloading the release binary adds no obligation to Bloodwork's own code. Vendoring source would mean carrying those notices.

**Maturity.** Very young and very busy.

- 368 commits, 25 contributors (one wrote most of it), releases 0.1.1 to 0.1.6 between 25 and 27 December.
- 192 pull requests merged, 46 open. 54 issues closed, 18 open, including unenforced CSP and mixed-content rules.
- 2,847 `test` blocks under `pkg/`, plus html5lib, test262, WPT, Playwright, Puppeteer and Selenium runners.
- Their own pass rates (26 December, Linux): test262 99.39%, WPT testharness files 71.01%, WPT reftests 66.63%, Playwright page tests over CDP 99.77% of what Chrome passes. Not re-run here.
- No security audit. It carries its own TLS client, also unaudited.

**API surface.** A CLI (`html`, `markdown`, `screenshot`, `pdf`, `eval`, `extract` and more), an HTTP API, `serve --cdp`, `serve --webdriver`, and an MCP server. The engine is split into Blood packages (`html`, `dom`, `css`, `layout`, `paint`, `engine`), none published to the registry, and the workspace pins Blood 0.0.21 while Bloodwork builds on 0.0.22.

**JavaScript:** yes. **Rendering:** its own layout and CPU rasterizer. No Chromium, no window, no audio or video.

### Against Bloodwork's engines

| | Chrome | Safari | headless (Marrow) | Blood Browser |
|---|---|---|---|---|
| JavaScript | yes | yes | no | yes |
| Layout and screenshots | yes | yes | no | yes, its own |
| Headed window | yes | yes | no | no |
| Parallel tests | yes | no | yes | yes |
| On disk | a full Chrome | ships with macOS | inside `bwork` | 25 MB (13 MB download) |

## Measured

27 December 2026, 02:56 to 03:20, Apple M4 Max, loopback, medians. The released `blood-browser-macos-arm64` 0.1.6 (checked against `SHA256SUMS`), `bwork` built from `e5c3add`, Google Chrome 159 and `headless-shell` 159.0.8154.112. Timing sections waited for a 5-minute load under 6; load rose during the run and stood at 19 just after the Chrome section, so read the Chrome rows as the softest.

### Bloodwork's own suites

`static`, `core`, `smoke` and `actions` all pass on Blood Browser with no code change, as does the generated 100-test app suite (`bench/gen-suite100.mjs`). The daemon works, `browser_snapshot` over MCP returns an accessibility tree with `ref=` numbers, a wrong assertion fails as it should, and `--shot` writes MP4 and VTT files (one frame inspected: correct page, red button and all).

### Server-rendered pages

| | headless (Marrow) | Blood Browser | headless shell | Google Chrome |
|---|---|---|---|---|
| one test, new process (n=9) | **4 ms** | 65 ms | 168 ms | 391 ms |
| 50 tests, 1 worker (n=3) | **20 ms** | 2.18 s | 3.43 s | 6.15 s |
| 50 tests, 4 workers (n=3) | **7 ms** | 0.68 s | 1.04 s | 2.65 s |
| peak memory, 1 test | **4 MB**\* | 44 MB | 241 MB | 690 MB |
| peak memory, 50 tests, 4 workers | **5 MB** | 239 MB | 1.2 GB | 4.0 GB |

\*From the README; this run ended before the sampler saw it.

### Load and parse one page

One `goto` in a new process, which includes starting the engine (n=9).

| page | headless (Marrow) | Blood Browser | headless shell |
|---|---|---|---|
| `/` | 3 ms | 21 ms | 117 ms |
| `/search` | 3 ms | 19 ms | 116 ms |
| `/login` | 3 ms | 19 ms | 113 ms |
| `/app.html` | 3 ms | 20 ms | 114 ms |
| `/act.html` | 3 ms | 22 ms | 121 ms |
| `/bench.html` | 3 ms | 19 ms | 112 ms |

The `app`, `act` and `bench` pages need JavaScript; the Marrow column there is the time to parse markup whose scripts never run.

### Operations and the JavaScript suite

| | Blood Browser | headless shell |
|---|---|---|
| cold launch to first page | **15 ms** | 98 ms |
| context on demand | **0.2 ms** | 27 ms |
| navigate and assert | **0.8 ms** | 3.4 ms |
| click (with the stability wait) | 33.3 ms | 33.3 ms |
| 100-test app suite, 1 worker | **18.7 s**, 110 MB | 22.5 s, 326 MB |
| 100-test app suite, 4 workers | **4.85 s**, 360 MB | 6.05 s, 1.3 GB |

Google Chrome took 8.2 s and 4.6 GB for the suite with 4 workers. Headless (Marrow) cannot run it. Safari was not re-run; the README has 32.3 s for 50 tests where Chrome took 4.61 s.

### Parser speed

Not re-run. aloha-html (Marrow then, Fibrin after that) measured these on 26 December over 22 real pages ([RESULTS.md](https://github.com/keonik/aloha-html/blob/main/bench/RESULTS.md#against-the-other-new-parsers-blood-0023)), parsing only, on Blood 0.0.23, against Blood Browser at `7930f96`:

| parser | MB/s | peak memory, 16 MB spec | same output as Marrow |
|---|---|---|---|
| Marrow | **811** | **71 MiB** | |
| Blood Browser `pkg/html` | 328 | 363 MiB | 18 of 22 pages |
| blood-web `pkg/html` | 260 | 577 MiB | 4 of 22 pages |

The differences were not diagnosed, so they are not proven errors.

### Conformance

HTML tree construction, using the web-platform-tests fixtures in Marrow's `tests/tree-construction`.

| engine | how it was run | passed |
|---|---|---|
| Marrow at Bloodwork's pin (`0cd62cf`) | its own runner, 1,973 cases | 1,967 (99.7%) |
| Blood Browser 0.1.6 | live page over CDP, 1,945 cases | 1,849 (95.1%) |
| Chrome headless shell 159 (control) | the same harness | 1,840 (94.6%) |

The last two rows are comparable with each other, not with the first: the live harness skips `script-off` cases and reads the DOM through script. 77 failures in each come from `processing-instructions.dat`, new behaviour that Chrome 159 does not have either. Outside that file Blood Browser misses 19 and Chrome 28. Marrow's six misses all need scripts during parsing.

Blood Browser's own html5lib runner did not build on Blood 0.0.22 (`type_mismatch` at `pkg/html/runner.blood:229`), probably because of the 0.0.21 pin. It was not tried on 0.0.21.

## Options

| option | work | verdict |
|---|---|---|
| **Selectable CDP backend** | small | **Do this.** The protocol is already there. |
| Link its engine into `bwork` as a second in-process engine | large: a new `Page` engine, a Git dependency on unpublished packages, a toolchain mismatch, a much bigger binary | No. Revisit when the packages are published and stable. |
| Swap Marrow for its parser | medium | No. It is 2.5 times slower with 5 times the memory on the large page, and headless is fast because it is small. |

## Recommended plan

1. **Name it.** Add `blood-browser` to `detect()` in `src/browser.blood`, found on `PATH`, in `~/.local/bin` or under `$BWORK_BROWSERS`, with kind `Cdp`. It must be excluded from `auto`, which today takes the first `Cdp` entry it finds.
2. **Fetch it.** `bwork install blood-browser` downloads a pinned release asset and checks its SHA-256, recorded in `bwork`, not just read from the same release. macOS arm64 and Linux x64 and arm64.
3. **Refuse what cannot work.** `bwork record URL` needs a window: say so instead of hanging. `--browser real` is unaffected.
4. **Keep it honest.** Run the example suites against it in `bench/run.sh`, add it to the README's "What works per browser" table as *experimental*, and print the engine name in results.

Messages, in the house voice:

```text
bwork: blood-browser is not installed. `bwork install blood-browser` (13 MB. no Chrome harmed.)
bwork: blood-browser has no window to record. use --browser chrome.
bwork: blood-browser 0.1.6 (experimental). green here is not green in Chrome.
```

The third line prints once per run. Keep their name for the engine; the puns are for our own projects.

The change is roughly 100 to 150 lines, most of it the installer. Steps 1 and 3 alone are a useful first cut.

Untested and to be covered when building: `--retries` and `--repeat` at scale, Linux, `download` under parallel load, pages outside the examples, long daemon sessions.

## Risks

- **A pass is not a Chrome pass.** Layout and web APIs differ, and Bloodwork's actionability checks depend on layout.
- **Churn.** Six releases in three days. Pin a version and move it on purpose.
- **Security.** Unaudited engine and TLS. Use it on your own pages, not the open web with secrets in reach.
- **Ownership.** A company project with one main author. Its direction is theirs.
- **Heavy apps.** Their own documentation says these can be slow and Chrome wins some; none were measured here.

## What Bloodwork gains

JavaScript tests with no Chrome: a 25 MB download instead of 105 MB (headless shell) or 201 MB (Chromium), about a third of the memory on the app suite, and 17 to 20% less wall time there. It fills the gap between `headless`, which is instant and runs no scripts, and Chrome, which runs everything and weighs gigabytes. It also makes the whole stack Blood.

## Worth sending upstream

They take pull requests (MIT). Nothing has been filed.

- The html5lib runner's type error on Blood 0.0.22, or a move off the 0.0.21 pin.
- The 19 tree-construction misses outside `processing-instructions.dat`, reduced to cases.
- The CDP tree-construction harness used above, as a test of the release binary rather than of the parser package. It is a scratch script today (`/tmp/bwb/scripts/conf.mjs`); copy it into `bench/` first if it is wanted.
