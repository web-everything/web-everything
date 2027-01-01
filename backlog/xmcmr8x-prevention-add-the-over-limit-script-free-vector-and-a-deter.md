---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:conformance-vectors/arrange.vectors.ts", "we:conformance-vectors/__tests__/arrange.vectors.test.mjs"]
dateOpened: "2027-01-01"
tags: []
---

# Prevention — Add the over-limit script-free vector and a deterministic test requiring it to reject a faulty sa… (from web-everything/web-everything#8342 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this PR's latest advisory review named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:conformance-vectors/arrange.vectors.ts` — Add the over-limit script-free vector and a deterministic test requiring it to reject a faulty sample that ignores the limit when script is disabled.
2. `we:conformance-vectors/arrange.vectors.ts:261` — Generate closed-child cases across all five roles and both element types, with a deterministic test requiring each case to reject its corresponding role-specific visibility fault.
3. `we:conformance-vectors/arrange.vectors.ts:261` — Generate `a-closed-dialog-among-the-children` and `a-closed-popover-among-the-children` over all five roles with role-specific faulty samples, and add a suite check that every LA-5 case kind exists for each role or is named under 'Not graded'.
4. `we:conformance-vectors/arrange.vectors.ts:256` — Generate the two open cases over all five roles too, with a faulty sample per role; the same per-role coverage check for LA-5 would catch this.
5. `we:conformance-vectors/arrange.vectors.ts:322` — Add a script-off switcher case with one child more than the limit and a faulty sample that drops the limit without a script; a suite check could ask that each role's settings appear in at least one script-off case.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8342@3b9912a1509d2eb576c1891c5caf6fe837b940d2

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
