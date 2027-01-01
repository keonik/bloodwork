This is a Blood package (`package.blood`, sources in `src/`). The product is Bloodwork, the CLI is `bwork`; names live in `src/name.blood`.

Run `blood guide` for syntax and `blood check`, `blood test`, `blood lint` after edits. `bench/run.sh` reproduces the README's numbers.

Write no new comments, `///` included. Put a reason in a name, a test name, an ADR in `docs/adr` or a `wiki/decision-*.md` page.
`scripts/comments.sh check` enforces this in CI. Comments already there are counted per file in `comment-baseline.json`, which only goes down: after deleting some, run `scripts/comments.sh baseline`; after renaming a file, move its entry by hand.

Before planning or editing, run `bun scripts/adrs.ts <paths>` and read the records it lists; when you change a rule one records, update it in the same PR. `bun scripts/adrs.ts --check` runs in CI.

After changing `extension/`, run `node bench/build-id.mjs` and rebuild `bwork`; `bench/popup-test.mjs` and `bench/arguments-test.mjs` fail otherwise.
