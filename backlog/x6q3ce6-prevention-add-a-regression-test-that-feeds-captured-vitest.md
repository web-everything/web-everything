---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/ci/shard-failure-summary.mjs", "we:scripts/conveyor/soak/breaks/scratch-tests-forge-command.mjs", "we:scripts/lib/__tests__/daemon-rebuild-auto-rebase.test.mjs", "we:scripts/ci/__tests__/shard-failure-summary.test.mjs", "we:scripts/conveyor/soak/breaks/__tests__/scratch-tests-forge-command.test.mjs"]
dateOpened: "2026-11-28"
tags: []
---

# Prevention — Add a regression test that feeds captured vitest failure output from this test file (code frame p… (from web-everything/web-everything#7633 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/ci/shard-failure-summary.mjs:49` — Add a regression test that feeds captured vitest failure output from this test file (code frame plus diff) to classifyShardLog and asserts cause=null. Anchor matches to vitest's error-line shapes (for example a line starting with `Error:` or `[vitest-pool]`, or a `code: 'ERR_WORKER_OUT_OF_MEMORY'` property) rather than bare substrings.
2. `we:scripts/ci/shard-failure-summary.mjs:34` — Change the pattern to `errors?\b` and add a `1 error` fixture. More generally, generate parser fixtures from the reporter's own output (run a tiny failing vitest project) instead of hand-written strings.
3. `we:scripts/conveyor/soak/breaks/scratch-tests-forge-command.mjs:31` — Add the named duplicate-registration regression to the existing ownership suite as a deterministic CI guard.
4. `we:scripts/lib/__tests__/daemon-rebuild-auto-rebase.test.mjs:120` — Add deterministic regression tests asserting listener multiplicities and completed closer effects after a reporter rejection.
5. `we:scripts/ci/__tests__/shard-failure-summary.test.mjs:91` — Extend the named test with omitted and invalid options, assert retained-buffer size, and check truncation immediately beyond 64 KiB.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#7633@c014b45045539ec61b4eb53ba024577ff4cd0ff0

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
