---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/held-cards-io.mjs", "we:scripts/__tests__/held-cards-io.test.mjs"]
dateOpened: "2026-12-05"
tags: []
---

# Prevention — Add a test asserting that a run with zero filed items releases its lane and does not print the 'd… (from web-everything/web-everything#7796 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/held-cards-io.mjs:268` — Add a test asserting that a run with zero filed items releases its lane and does not print the 'do not run file again' recovery text. A lint cannot catch this; it needs a behaviour test.
2. `we:scripts/__tests__/held-cards-io.test.mjs:75` — Assert `options.timeout` and `options.maxBuffer` on every new bounded subprocess call in the test, as the audit test already does.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#7796@2e6afe0d63b25c57b53e9a7c3e22f053fec736d7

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
