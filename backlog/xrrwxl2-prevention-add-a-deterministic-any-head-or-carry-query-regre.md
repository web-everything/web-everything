---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/lib/drain-red-team-evidence.mjs", "we:scripts/lib/__tests__/drain-red-team-evidence.test.mjs"]
dateOpened: "2026-12-29"
tags: []
---

# Prevention — Add a deterministic any-head or carry-query regression with a settled newest run that would other… (from web-everything/web-everything#8180 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/lib/drain-red-team-evidence.mjs:636` — Add a deterministic any-head or carry-query regression with a settled newest run that would otherwise return a result, assert that an unread changed mandatory record forces a hold, and require deletion of the guard to fail that named test.
2. `we:scripts/lib/drain-red-team-evidence.mjs:636` — Add a carry or any-head case to we:review-run-index-limits.fs.test.mjs: newest run on another head, budget exhausted, left-out record rewritten as a rejection with its old mtime, expecting a hold. For the class, add a mutation gate on changed lines of the evidence readers that deletes each new guard and requires a named test to redden.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8180@30993e0abdf5e62b6bb6c9920bb0e4526541c44c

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
