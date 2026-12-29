---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/lib/review-run-index.mjs", "we:scripts/lib/drain-red-team-evidence.mjs", "we:scripts/lib/__tests__/review-run-index.test.mjs", "we:scripts/lib/__tests__/drain-red-team-evidence.test.mjs"]
dateOpened: "2026-12-29"
tags: []
---

# Prevention — Add deterministic, parameterized boundary tests at and beyond both limits to the required test su… (from web-everything/web-everything#8168 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/lib/review-run-index.mjs:36` — Add deterministic, parameterized boundary tests at and beyond both limits to the required test suite, including assertions that oversized side files are rejected before their contents are read.
2. `we:scripts/lib/drain-red-team-evidence.mjs:627` — Add a named case to we:review-run-index.test.mjs: use cappedStore, fill it, and have the injected `read` rewrite a skipped record into a 'changes' verdict for this PR while this PR's own record is being read. Assert that the result is that rejection or a hold. For the class: a diff-scoped mutation gate that deletes each added statement in the red-team evidence modules and requires a named test to fail.
3. `we:scripts/lib/review-run-index.mjs:205` — Add three small named cases: a store within the budget where every record is still read; a valid JSON progress or side file above 8 MiB that is refused; and a verified table with an older validationVersion that yields no skipped records. The same diff-scoped mutation gate would catch the class.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8168@c66f5d62da216ee2af46336ee407ead1203e0b4e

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
