---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/operations/canonical-audit-gate.mjs", "we:scripts/operations/__tests__/canonical-audit-gate.test.mjs"]
dateOpened: "2026-11-30"
tags: []
---

# Prevention — Have the gate return a structured unknown: true field on infrastructure failures instead of regex… (from web-everything/web-everything#7688 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/operations/canonical-audit-gate.mjs:103` — Have the gate return a structured `unknown: true` field on infrastructure failures instead of regex-matching messages, and add an audit-on-ready test that drives the real gate with a failing fetch and asserts `owed-unknown`.
2. `we:scripts/operations/canonical-audit-gate.mjs:87` — Keep one shared table of gate reasons with a `reauditable` flag, with a test that every reason the gate can return is classified by every consumer, including planAuditOwed.
3. `we:scripts/operations/canonical-audit-gate.mjs:97` — Add table rows for status 1 with stdout, status 1 with stderr and status 0 with output to both probe test tables; a mutation check on changed guard conditions would catch this class.
4. `we:scripts/operations/canonical-audit-gate.mjs:97` — Add one it.each row to the 'empty net diff admission' table in we:canonical-audit-gate.test.mjs: quietError = {status:1, stderr:'warning'} expecting canonical-audit-missing. Add another where the probe returns non-empty output on status 0. More broadly, add a review lens that requires a test for each clause of a multi-clause fail-closed guard.
5. `we:scripts/operations/canonical-audit-gate.mjs:81` — Add a check:standards rule on PR bodies: either inline the prep's Acceptance and Test plan sections, or attach them to the review material.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#7688@8136afeb5658c4a4c998e57c35e2b40a94844717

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
