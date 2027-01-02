---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:conformance-vectors/record-series.vectors.ts", "we:conformance-vectors/detail-panel-harness-contract.md", "we:conformance-vectors/__tests__/record-series.vectors.test.mjs"]
dateOpened: "2027-01-02"
tags: []
---

# Prevention — A suite test that, for every hidden value holding a run of digits, requires nowhere to list that… (from web-everything/web-everything#8371 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this PR's latest advisory review named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:conformance-vectors/record-series.vectors.ts:195` — A suite test that, for every hidden value holding a run of digits, requires `nowhere` to list that run on its own. Here the fix is nowhere: ['777'], which also covers 'full 777'.
2. `we:conformance-vectors/detail-panel-harness-contract.md:155` — A test that gives the model an unknown `with` for `answer-read` and expects an incomplete report naming it, like the arrange test 'reports a key that it cannot read as incomplete, by its name'.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8371@18200cd688b4e24e45fd37d5e36aeb09c6417877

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
