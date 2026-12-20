---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:package.json", "we:scripts/check-site-demo-links.mjs", "we:scripts/build-site-demos.mjs", "we:scripts/__tests__/check-site-demo-links.test.mjs", "we:scripts/__tests__/build-site-demos.test.mjs"]
dateOpened: "2026-12-20"
tags: []
---

# Prevention — Run the Tier-1 command (npm run build:site && node we:scripts/check-site-demo-links.mjs) as a CI step afte… (from frontier-ui/frontierui#69 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:package.json:19` — Run the Tier-1 command (`npm run build:site && node we:scripts/check-site-demo-links.mjs`) as a CI step after `npm ci && build:packages`. As part of that, either add rich-text-editor-slate to `build:packages` or have `build:site` build it.
2. `we:scripts/check-site-demo-links.mjs:96` — Use a CI step running the Tier-1 command, the same gate as the previous finding, and require the PR body to paste the checker's output line. Fix or remove the two dead links in a separate demo-content slice, as the design ruling plans.
3. `we:scripts/build-site-demos.mjs:223` — Add a self-test fixture with two demos where only one fails. Assert that the other demo's path does not appear in the message, or use the error's `id`/importer chain to name the entry.
4. `we:scripts/build-site-demos.mjs:172` — Add one vitest case in scripts/__tests__ that imports `selfTestCases` from both scripts and runs each case. Alternatively, add a `check:standards` rule that every `--self-test` entrypoint under scripts/ is referenced by a vitest file or a CI step.
5. `we:scripts/build-site-demos.mjs:230` — Add a vitest wrapper, for example we:scripts/__tests__/site-demo-selftests.test.ts. It should do `for (const [name, run] of selfTestCases()) it(name, run)` for both scripts. Also add a check:standards rule that flags any exported selfTestCases() not imported by a *.test.ts file.
6. `we:scripts/check-site-demo-links.mjs:36` — Make the no-execute case assert an observable side effect. For example, the fixture script sets a global (globalThis.__executed = 1) or appends an element, and the test asserts it is absent. Or attach a window 'error' listener and assert it never fires. Wire it into vitest along with the self-test wrapper above.

Idempotency key (do not edit): approval-prevention-key:frontier-ui/frontierui#69@48133a3ff49c304c7909d452c2b4d8f5c75a6684

## Acceptance

- [A1] **Executable** — TODO: a command that fails before this item lands and passes after.

Hint: a card that loosens a refusal needs two Must lines — what happens on error (refuse), and every input kind besides source code (docs, config, data) that the loosening must still treat cautiously.

Hint: For any receive or write endpoint, specify the body-size cap, rate limit, CSRF/origin check, and protection against abuse of state-resetting triggers; mirror each in the port test plan, or explain why it does not apply.

## Non-goals

- [N1] TODO: what this item deliberately does not do — or `n/a: <why>` when nothing is excluded.

## Edge cases this change must handle

One line per class: either the handling, or `n/a: <why>`.

1. **Untrusted text** — TODO: the handling, or n/a: <why>.
2. **Truncated reads** — TODO: the handling, or n/a: <why>.
3. **Shared state files** — TODO: the handling, or n/a: <why>.
4. **Fail closed** — TODO: the handling, or n/a: <why>.
5. **Identity scoping** — TODO: the handling, or n/a: <why>.
6. **State over time** — TODO: the handling, or n/a: <why>.
7. **Who wrote it** — TODO: the handling, or n/a: <why>.
