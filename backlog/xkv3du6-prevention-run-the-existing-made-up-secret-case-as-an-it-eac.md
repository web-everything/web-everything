---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/operations/review-loop-cli.mjs", "we:scripts/operations/land-prevention-card.mjs", "we:scripts/operations/__tests__/review-loop-cli.test.mjs", "we:scripts/operations/__tests__/land-prevention-card.test.mjs"]
dateOpened: "2026-12-30"
tags: []
---

# Prevention — Run the existing made-up-secret case as an it.each over refused, thrown and unwritable-record fai… (from web-everything/web-everything#8192 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/operations/review-loop-cli.mjs:591` — Run the existing made-up-secret case as an it.each over refused, thrown and unwritable-record failures, asserting on both the stored records and the output lines. A lint rule against e.message in outbox.release and owedError arguments would catch the class.
2. `we:scripts/operations/land-prevention-card.mjs:999` — Add a named test in 'the filing job': corrupt the record file after jobArgs(), run the job, and assert that land was not called and the output says 'nothing filed'.
3. `we:scripts/operations/review-loop-cli.mjs:1225` — Add a named test: a parked round-cards run whose stored receipt has the right head and another fingerprint, resumed with --answer=accept, must stay parked with no label effect.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8192@1e68444a0c608ae188618bb80dbf8d0e8d6849bd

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
