---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/lib/drain-mq-flake-rerun.mjs", "we:scripts/lib/__tests__/drain-mq-flake-rerun.test.mjs"]
dateOpened: "2026-12-02"
tags: []
---

# Prevention — Add a same-length duplicate-plus-missing case (e.g. [{id:1,run:'9'},{id:1,run:'9'}] against candi… (from web-everything/web-everything#7770 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/lib/drain-mq-flake-rerun.mjs:138` — Add a same-length duplicate-plus-missing case (e.g. [{id:1,run:'9'},{id:1,run:'9'}] against candidates [1,2]) to the 'refuses %s before spending budget' table. More broadly, run a mutation pass (e.g. Stryker on scripts/lib/drain-*.mjs) to flag guard clauses no test defends.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#7770@a2486f603b839edad0df469139d3890a55529a66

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
