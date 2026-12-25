---
kind: story
size: 2
status: open
scope: ["we:scripts/ci/__tests__/shard-assign.test.mjs"]
dateOpened: "2026-12-25"
tags: []
---

# Red-team follow-ups [correctness-in-normal-use, coverage-or-style, live-reproduced] from web-everything/web-everything#8047 (head 0b16a251e)

Filed mechanically by the red-team gate: the post-accept red team on web-everything/web-everything#8047 (reviewed head `0b16a251e99b9df29e7486501310ed63374ccbea`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:scripts/ci/__tests__/shard-assign.test.mjs:344` — (failing-input, degraded) Soak files receive execution credit even when the runner excludes them
   - Scenario: Add test.exclude: ['we:scripts/conveyor/soak/breaks/lane-pool-git-diet.soak.test.mjs'] to we:vitest.soak.config.ts. The soak runner uses that configuration, but the inventory credits listAllSoakFiles() without consulting its include/exclude rules. The excluded test therefore remains accounted for without executing or requiring a NOT_RUN entry. Inventory credit should require both shard assignment and runner discovery.
   - Class: correctness-in-normal-use (basis: A read-only probe confirmed that the real listAllSoakFiles() includes this target and the PR's notRunProblems function returns no problems when it receives that assignment. we:run-shard.mjs explicitly invokes Vitest with we:vitest.soak.config.ts. Dependencies were absent, so actual Vitest exclusion was not executed.)
   - Also class: coverage-or-style
   - Claude's re-check: demonstrated break
2. `we:scripts/ci/__tests__/shard-assign.test.mjs:189` — (edge-case, degraded) Inert JavaScript examples are falsely classified as test files
   - Scenario: Track we:scripts/fixtures/documentation-example.mjs containing export const example = '\nit("example only", () =&gt; {});\n'; with actual newline characters inside the template. The module exports text and declares no tests, but testFiles classifies it as a test and notRunProblems rejects it as unaccounted for. Ordinary code examples should not require test-suite membership or NOT_RUN exceptions; declarations inside strings and comments should be ignored.
   - Class: live-reproduced (basis: Executed the PR's actual testFiles and notRunProblems functions in a read-only VM with the regular-file fixture supplied in memory. They returned the fixture as a test and emitted the 'has tests but no suite of CI runs it' error. The example also parsed successfully as JavaScript.)
   - Also class: coverage-or-style
   - Claude's re-check: demonstrated break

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
