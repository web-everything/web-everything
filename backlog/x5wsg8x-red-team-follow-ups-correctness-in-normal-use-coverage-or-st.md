---
kind: story
size: 2
status: open
scope: ["we:scripts/ci/__tests__/shard-assign.test.mjs"]
dateOpened: "2026-12-25"
tags: []
---

# Red-team follow-ups [correctness-in-normal-use, coverage-or-style] from web-everything/web-everything#8047 (head 38ae2704e)

Filed mechanically by the red-team gate: the post-accept red team on web-everything/web-everything#8047 (reviewed head `38ae2704e6c9f5f20cbdd2226a821a34615926da`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:scripts/ci/__tests__/shard-assign.test.mjs:189` — (failing-input, degraded) Test examples inside strings and comments become mandatory test files
   - Scenario: Add a tracked we:src/example.js containing export const example = '\nit('sample', () =&gt; {});\n'; with actual newlines inside the template literal. testFiles includes we:src/example.js even though the module only exports text. Since no suite discovers that ordinary source module and NOT_RUN does not name it, the inventory assertion fails. The same happens with the example inside a block comment. Non-executable examples should not require suite membership or an exemption.
   - Class: correctness-in-normal-use (basis: Evaluated the exact added testFiles implementation with in-memory regular-file fixtures. Both valid JavaScript inputs—the template literal and block comment—returned we:src/example.js as a test file. No checkout files were changed.)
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
