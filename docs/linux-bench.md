# bwork against Playwright on Linux

27 December 2026. [Run 52075533810](https://github.com/keonik/bloodwork/actions/runs/52075533810), commit `4330bd0`, 20 runs per tool per cell.

**On Linux, bwork is faster and smaller on the 100-test suite without video, and it is much flakier than Playwright on a real app's suite.** On the RealWorld app, every one of its 80 runs had a failed test. Playwright had none in 40 runs at the suite's own setting of 1 worker.

## Short version

| | bwork | Playwright | result |
|---|---|---|---|
| 100 tests, Chrome, 4 workers | 14.6 s | 18.1 s | bwork wins, 1.24x |
| 100 tests, Chrome, 1 worker | 32.9 s | 49.1 s | bwork wins, 1.49x |
| 100 tests, headless shell, 4 workers | 7.2 s | 13.9 s | bwork wins, 1.92x |
| 100 tests, headless shell, 1 worker | 23.7 s | 43.8 s | bwork wins, 1.85x |
| Flake rate, 100 tests, no video | 0 of 8,000 | 0 of 8,000 | tie |
| Flake rate, 100 tests, video at 1280x720 | 67 of 8,000 (0.84%) | 1 of 8,000 | **bwork loses** |
| Flake rate, real app, 1 worker | 241 of 3,080 (7.8%) | 0 of 3,080 | **bwork loses** |
| Flake rate, real app, 4 workers | 312 of 3,080 (10.1%) | 53 of 3,080 (1.7%) | **bwork loses** |
| Tests of the real suite it can run (of 124) | 77 | 124 | **bwork loses** |

Times are medians. The full tables below have the ranges, and peak memory: bwork used less in every cell, 1.19x to 3.24x.

With video on, wall time was mixed: against Playwright at the same 1280x720 size, ties on Chrome, and on headless shell 1.23x (1 worker) and 1.12x with overlapping ranges (4 workers). Against Playwright's default 800x450 video, bwork lost at 4 workers (1.30x on Chrome, 1.13x on headless shell).

The real app's wall times are in the table but **are not a speed comparison**: no bwork run passed, and a failed test both waits out a 5 s timeout and skips its remaining steps.

## Why bwork fails

553 failed executions on the app, by symptom: an article did not publish (357), a submit button stayed disabled (109), some other assertion (87). On the 100 tests with video: a checkout step had no effect (52), an element never appeared (15).

Most of these look like typed text or clicks getting lost. One cause is confirmed on a Mac, not on Linux: bwork builds the next test's browser context while the current test runs, and the new page takes focus. A throwaway build that sends `Emulation.setFocusEmulationEnabled` to each page (`src/spare.blood`) went from 1 to 4 failures per run to 1 per run, over 5 runs each of the app suite at 4 workers. The change is **not** in this branch: everything here is bwork as shipped.

Playwright's 53 app failures, all at 4 workers, are two tests that depend on what else is in the shared database (`should display popular tags`, `should display article preview correctly`). The suite declares 1 worker.

## The real app

[RealWorld "Conduit"](https://github.com/realworld-apps/realworld): the [Angular front end](https://github.com/realworld-apps/angular-realworld-example-app) (`a7a19c5`) and the [Nitro, Prisma and SQLite backend](https://github.com/realworld-apps/nitro-prisma-zod-realworld-example-app) (`80a168e`), both on the runner, with the database reset to the same seed before every run. For both tools, the icon font is served locally, the web fonts are dropped and `api.realworld.io` resolves to the runner itself, so one test image never loads. Its e2e specs have 140 tests.

| tests | count |
|---|---|
| ported to bwork (`bench/linux/port.mjs`) | 77 |
| not portable: `error-handling.spec.ts`, fakes responses with `page.route` | 31 |
| not portable: `user-fetch-errors.spec.ts`, the same | 14 |
| not portable: two "server returns 200 instead of 204" tests, the same | 2 |
| left out: `@security`, which the app's own `test:e2e` excludes; no port was attempted | 16 |

The port is not a line-for-line equal:

- 8 tests watch a request the original watched (`waitForResponse`, `page.route` that passes it through), with an XHR and fetch hook from `eval`.
- 9 tests set up data with `fetch` from the page instead of Playwright's `request` fixture, which costs bwork an extra page load.
- 2 tests clear `localStorage` in place of a second browser context.
- `:has-text()` became a text filter run in the page; the element is tagged, then clicked for real.
- bwork's `expect` takes the first match. Playwright's refuses several, so bwork can pass where Playwright would object.

Playwright ran upstream's specs with four mechanical edits (`bench/linux/setup-app.sh`): public API addresses pointed at the local server, every explicit wait limit set to bwork's 5 s, unique names per worker, and `.first()` on one assertion that fails strict mode on every run. The whole of `test:e2e` (124 tests) passed all but 1 or 2 tests in each of 4 runs on the runners.

## Full results

A cell is one job on one machine, with the tools taking turns. Under 10% apart is a tie. Peak memory is the sum of PSS over the command's process tree, sampled every 250 ms; the app's servers are not counted.

| suite | browser | workers | video | tool | runs | wall s, median (range) | wall s, runs with no failure only | peak memory MB (PSS), median (range) | runs with a failure | failed / executed | flaky tests | always failing |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| app | chrome | 1 | off | bwork | 20 | 109.4 (100.9 to 130.3) | none | 525 (521 to 533) | 20/20 | 113/1540 (7.34%) | 37 of 77 | 0 |
| app | chrome | 1 | off | playwright | 20 | 93.6 (92.5 to 95.9) | 93.6 (92.5 to 95.9), n=20 | 778 (752 to 820) | 0/20 | 0/1540 (0.00%) | 0 of 77 | 0 |
| app | chrome | 4 | off | bwork | 20 | 51.8 (46.4 to 56.5) | none | 1365 (1346 to 1395) | 20/20 | 147/1540 (9.55%) | 39 of 77 | 0 |
| app | chrome | 4 | off | playwright | 20 | 52.3 (48.6 to 55.5) | 49.3 (48.6 to 50.1), n=2 | 1819 (1694 to 1881) | 18/20 | 29/1540 (1.88%) | 2 of 77 | 0 |
| app | headless-shell | 1 | off | bwork | 20 | 107.9 (96.7 to 123.5) | none | 275 (263 to 279) | 20/20 | 128/1540 (8.31%) | 26 of 77 | 0 |
| app | headless-shell | 1 | off | playwright | 20 | 91.0 (88.9 to 97.3) | 91.0 (88.9 to 97.3), n=20 | 606 (576 to 646) | 0/20 | 0/1540 (0.00%) | 0 of 77 | 0 |
| app | headless-shell | 4 | off | bwork | 20 | 38.9 (35.8 to 41.7) | none | 581 (571 to 599) | 20/20 | 165/1540 (10.71%) | 35 of 77 | 0 |
| app | headless-shell | 4 | off | playwright | 20 | 42.8 (40.8 to 47.1) | 42.6 (41.7 to 42.9), n=4 | 1443 (1350 to 1519) | 16/20 | 24/1540 (1.56%) | 2 of 77 | 0 |
| suite100 | chrome | 1 | off | bwork | 20 | 32.9 (31.1 to 34.0) | 32.9 (31.1 to 34.0), n=20 | 474 (472 to 477) | 0/20 | 0/2000 (0.00%) | 0 of 100 | 0 |
| suite100 | chrome | 1 | off | playwright | 20 | 49.1 (48.2 to 50.0) | 49.1 (48.2 to 50.0), n=20 | 706 (674 to 731) | 0/20 | 0/2000 (0.00%) | 0 of 100 | 0 |
| suite100 | chrome | 1 | on | bwork | 20 | 65.8 (63.6 to 75.6) | 65.6 (63.6 to 66.7), n=16 | 659 (624 to 692) | 4/20 | 5/2000 (0.25%) | 5 of 100 | 0 |
| suite100 | chrome | 1 | on | playwright | 20 | 66.7 (65.1 to 68.0) | 66.7 (65.1 to 68.0), n=20 | 854 (822 to 878) | 0/20 | 0/2000 (0.00%) | 0 of 100 | 0 |
| suite100 | chrome | 1 | on | playwright-default-size | 20 | 62.1 (60.7 to 63.4) | 62.1 (60.7 to 63.4), n=20 | 786 (758 to 819) | 0/20 | 0/2000 (0.00%) | 0 of 100 | 0 |
| suite100 | chrome | 4 | off | bwork | 20 | 14.6 (14.2 to 15.4) | 14.6 (14.2 to 15.4), n=20 | 1118 (1079 to 1172) | 0/20 | 0/2000 (0.00%) | 0 of 100 | 0 |
| suite100 | chrome | 4 | off | playwright | 20 | 18.1 (17.7 to 18.8) | 18.1 (17.7 to 18.8), n=20 | 1773 (1724 to 1788) | 0/20 | 0/2000 (0.00%) | 0 of 100 | 0 |
| suite100 | chrome | 4 | on | bwork | 20 | 39.0 (35.6 to 42.7) | 37.0 (35.6 to 38.4), n=2 | 1469 (1410 to 1583) | 18/20 | 29/2000 (1.45%) | 17 of 100 | 0 |
| suite100 | chrome | 4 | on | playwright | 20 | 36.3 (34.8 to 37.3) | 36.0 (34.8 to 36.9), n=19 | 2168 (2054 to 2247) | 1/20 | 1/2000 (0.05%) | 1 of 100 | 0 |
| suite100 | chrome | 4 | on | playwright-default-size | 20 | 30.1 (29.5 to 31.1) | 30.1 (29.5 to 31.1), n=20 | 1958 (1895 to 2025) | 0/20 | 0/2000 (0.00%) | 0 of 100 | 0 |
| suite100 | headless-shell | 1 | off | bwork | 20 | 23.7 (23.5 to 23.8) | 23.7 (23.5 to 23.8), n=20 | 209 (206 to 210) | 0/20 | 0/2000 (0.00%) | 0 of 100 | 0 |
| suite100 | headless-shell | 1 | off | playwright | 20 | 43.8 (43.6 to 44.0) | 43.8 (43.6 to 44.0), n=20 | 561 (529 to 578) | 0/20 | 0/2000 (0.00%) | 0 of 100 | 0 |
| suite100 | headless-shell | 1 | on | bwork | 20 | 40.6 (39.5 to 41.1) | 40.6 (39.5 to 41.1), n=20 | 381 (330 to 388) | 0/20 | 0/2000 (0.00%) | 0 of 100 | 0 |
| suite100 | headless-shell | 1 | on | playwright | 20 | 50.1 (49.7 to 50.3) | 50.1 (49.7 to 50.3), n=20 | 674 (655 to 693) | 0/20 | 0/2000 (0.00%) | 0 of 100 | 0 |
| suite100 | headless-shell | 1 | on | playwright-default-size | 20 | 46.6 (46.4 to 46.9) | 46.6 (46.4 to 46.9), n=20 | 622 (581 to 645) | 0/20 | 0/2000 (0.00%) | 0 of 100 | 0 |
| suite100 | headless-shell | 4 | off | bwork | 20 | 7.2 (6.9 to 7.5) | 7.2 (6.9 to 7.5), n=20 | 423 (421 to 432) | 0/20 | 0/2000 (0.00%) | 0 of 100 | 0 |
| suite100 | headless-shell | 4 | off | playwright | 20 | 13.9 (13.8 to 14.1) | 13.9 (13.8 to 14.1), n=20 | 1371 (1337 to 1388) | 0/20 | 0/2000 (0.00%) | 0 of 100 | 0 |
| suite100 | headless-shell | 4 | on | bwork | 20 | 23.3 (22.3 to 28.0) | none | 811 (712 to 878) | 20/20 | 33/2000 (1.65%) | 16 of 100 | 0 |
| suite100 | headless-shell | 4 | on | playwright | 20 | 26.0 (25.4 to 26.5) | 26.0 (25.4 to 26.5), n=20 | 1823 (1777 to 1846) | 0/20 | 0/2000 (0.00%) | 0 of 100 | 0 |
| suite100 | headless-shell | 4 | on | playwright-default-size | 20 | 20.7 (20.3 to 21.2) | 20.7 (20.3 to 21.2), n=20 | 1591 (1539 to 1622) | 0/20 | 0/2000 (0.00%) | 0 of 100 | 0 |

### Wins and losses

| suite | browser | workers | video | against | wall time | peak memory |
|---|---|---|---|---|---|---|
| app | chrome | 1 | off | playwright | bwork loses, 1.17x | bwork wins, 1.48x |
| app | chrome | 4 | off | playwright | tie (-1%) | bwork wins, 1.33x |
| app | headless-shell | 1 | off | playwright | bwork loses, 1.19x, ranges overlap | bwork wins, 2.20x |
| app | headless-shell | 4 | off | playwright | tie (-9%) | bwork wins, 2.48x |
| suite100 | chrome | 1 | off | playwright | bwork wins, 1.49x | bwork wins, 1.49x |
| suite100 | chrome | 1 | on | playwright | tie (-1%) | bwork wins, 1.30x |
| suite100 | chrome | 1 | on | playwright-default-size | tie (+6%) | bwork wins, 1.19x |
| suite100 | chrome | 4 | off | playwright | bwork wins, 1.24x | bwork wins, 1.59x |
| suite100 | chrome | 4 | on | playwright | tie (+7%) | bwork wins, 1.48x |
| suite100 | chrome | 4 | on | playwright-default-size | bwork loses, 1.30x | bwork wins, 1.33x |
| suite100 | headless-shell | 1 | off | playwright | bwork wins, 1.85x | bwork wins, 2.68x |
| suite100 | headless-shell | 1 | on | playwright | bwork wins, 1.23x | bwork wins, 1.77x |
| suite100 | headless-shell | 1 | on | playwright-default-size | bwork wins, 1.15x | bwork wins, 1.63x |
| suite100 | headless-shell | 4 | off | playwright | bwork wins, 1.92x | bwork wins, 3.24x |
| suite100 | headless-shell | 4 | on | playwright | bwork wins, 1.12x, ranges overlap | bwork wins, 2.25x |
| suite100 | headless-shell | 4 | on | playwright-default-size | bwork loses, 1.13x | bwork wins, 1.96x |

### Video produced

| suite | browser | workers | tool | videos per run | seconds of footage per run, median | first file: codec, size, fps, seconds |
|---|---|---|---|---|---|---|
| suite100 | chrome | 1 | bwork | 100 | 35.55 | h264,1280,720,30/1,0.266667 |
| suite100 | chrome | 1 | playwright | 100 | 137.6 | vp9,1280,720,25/1,1.240000 |
| suite100 | chrome | 1 | playwright-default-size | 100 | 137.25 | vp9,800,450,25/1,1.200000 |
| suite100 | chrome | 4 | bwork | 100 | 57.15 | h264,1280,720,30/1,0.433333 |
| suite100 | chrome | 4 | playwright | 100 | 155.6 | vp9,1280,720,25/1,1.520000 |
| suite100 | chrome | 4 | playwright-default-size | 100 | 156 | vp9,800,450,25/1,1.480000 |
| suite100 | headless-shell | 1 | bwork | 100 | 28.3 | h264,1280,720,30/1,0.200000 |
| suite100 | headless-shell | 1 | playwright | 100 | 132.5 | vp9,1280,720,25/1,1.160000 |
| suite100 | headless-shell | 1 | playwright-default-size | 100 | 132.3 | vp9,800,450,25/1,1.200000 |
| suite100 | headless-shell | 4 | bwork | 100 | 47.35 | h264,1280,720,30/1,0.233008 |
| suite100 | headless-shell | 4 | playwright | 100 | 153.2 | vp9,1280,720,25/1,1.400000 |
| suite100 | headless-shell | 4 | playwright-default-size | 100 | 148.64999999999998 | vp9,800,450,25/1,1.280000 |

Both wrote 100 files per run. bwork's are a fifth to two fifths as long: Playwright's clips carry a tail of about a second, and bwork ran with `--pace 0`. One bwork clip was checked by eye on a Mac and showed the whole flow; they were not compared frame by frame.

## Setup

| setting | bwork | Playwright |
|---|---|---|
| version | 0.1.0 at `4330bd0`, built with Blood 0.0.22 | `@playwright/test` 1.66.1, latest on 27 December 2026 (`npm view`) |
| browser | the same binary: Google Chrome 159.0.8154.58, or Chrome for Testing headless shell 161.0.8219.4 | same |
| workers | `-j 1` or `-j 4`, no daemon | `--workers=1` or `4`; its default here would be 2 |
| browser sandbox | on | on (`chromiumSandbox: true`; its default is off) |
| retries, traces | none | none |
| on failure | `--artifacts` screenshot | `screenshot: 'only-on-failure'` |
| action and assertion limit | 5 s | 5 s |
| viewport | 1280x720 | 1280x720 |
| video | `--shot --pace 0`, 30 fps H.264 (libx264 through a shim) | 25 fps VP9, at 1280x720 and at its default 800x450 |

Runners: `ubuntu-latest`, image `ubuntu26 20261214.36.1`, Ubuntu 26.04.1, 4 vCPU, 15 GiB, Node 24.24.0, Bun 1.5.0, ffmpeg 8.0.1. The CPU differed between jobs (AMD EPYC 7763 and 9V74, Intel Xeon 6975P-C, 8573C and 8370C), so **compare within a row's cell, never across cells**. Shared runners are noisy; read the ranges.

**Recording does not work on Linux as shipped.** `src/record.blood` asks ffmpeg for `h264_videotoolbox`, which is macOS only. `bench/linux/shim/ffmpeg` swaps in `libx264 -preset veryfast`, so every video number for bwork is for a build a user does not have.

## Rerun

```sh
gh workflow run bench-linux.yml -f reps=20   # once the workflow is on the default branch; until then, push to this branch
node bench/linux/report.mjs docs/linux-bench/raw/*.jsonl
```

`docs/linux-bench/raw/` holds one JSON line per recorded run, with each test's result and first error, and each job's versions.

## What this does not show

- One app and one synthetic suite. Another app could flake more or less.
- Nothing about Firefox or WebKit, sharding, traces, or a warm bwork daemon.
- Whether fixing the focus bug clears the Linux failures, or what it does to bwork's times.
- ARM Linux, or any machine but GitHub's 4 vCPU runners.

## Claims not to make

- "bwork is as reliable as Playwright" or "not flaky": it failed far more often here.
- "8.0 s against 12.2 s" for Linux or CI. That is one Mac, 3 runs. The Linux numbers for that cell are 14.6 s and 18.1 s.
- "Twice as fast" without saying headless shell, 100 synthetic tests, no video. On Chrome at 4 workers it is 1.24x.
- Any speed claim about the real app, either way.
- "Records video on Linux", or a recording-overhead win.
- "Runs your Playwright suite": 77 of 124 tests, hand ported, and none of the request mocking.
- "Uses half the memory" as a general figure: it ranged from 1.19x to 3.24x less.
