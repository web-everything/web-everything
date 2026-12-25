---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:conformance-vectors/record-chart.vectors.ts", "we:conformance-vectors/__tests__/record-chart.vectors.test.mjs"]
dateOpened: "2026-12-25"
tags: []
---

# Prevention — Add columns twins of the hidden-part and hidden-record host-total cases, plus a check in we:recor… (from web-everything/web-everything#7991 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:conformance-vectors/record-chart.vectors.ts:205` — Add columns twins of the hidden-part and hidden-record host-total cases, plus a check in we:record-chart.vectors.test.ts that a case with both a hidden absence and `texts` exists for both `bars` and `columns`.
2. `we:conformance-vectors/record-chart.vectors.ts:234` — Put markup in the total entry of `texts`, add a columns twin, and add a test that the markup cases cover `partLabels`, per-part `texts` and the total `texts` entry for both forms.
3. `we:conformance-vectors/record-chart.vectors.ts:199` — Add a whole-record case with `{ reason: 'hidden' }` and a faulty sample that ignores this spelling on a whole-record entry, so the existing sample-to-case test keeps it covered.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#7991@1d5d4cab0aa93a97248eaa8e8f19c91162b5a867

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
