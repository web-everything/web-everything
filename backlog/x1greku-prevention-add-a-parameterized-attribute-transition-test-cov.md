---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:src/_includes/block-descriptions/input-family.njk", "we:conformance-vectors/input-family-harness-contract.md", "we:conformance-vectors/notification.vectors.ts", "we:conformance-vectors/notification-harness-contract.md", "we:conformance-vectors/__tests__/notification.vectors.test.mjs"]
dateOpened: "2026-12-27"
tags: []
---

# Prevention — Add a parameterized attribute-transition test covering disabled and type changes, and require eac… (from web-everything/web-everything#8121 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:src/_includes/block-descriptions/input-family.njk:21` — Add a parameterized attribute-transition test covering disabled and type changes, and require each attribute's preservation expectations to be explicit.
2. `we:conformance-vectors/input-family-harness-contract.md` — Add a machine-checked rule-to-case matrix covering each explicit guarantee and field variant, with named tests and required observation keys; keep manual visual checks explicitly tracked.
3. `we:conformance-vectors/notification.vectors.ts` — Require separate omitted, explicit-default, and invalid-value rows in the conformance coverage matrix for attributes with fallback behavior.
4. `we:conformance-vectors/notification-harness-contract.md` — Gate the suite on a rule-to-case matrix that distinguishes shown versus waiting updates and individual versus overlapping pause conditions, with required event, order, and timer assertions.
5. `we:conformance-vectors/notification.vectors.ts:60` — A check:standards rule: for each suite, every page-supplied text input (message, action label, label) must appear in a case that contains markup and observes `noElement`, on both the show and update steps, or be named under 'Not graded'.
6. `we:src/_includes/block-descriptions/input-family.njk:18` — A check:standards rule: a block page that has rules and takes string attributes shown to the reader must cite RV-10 or state its own text-is-text rule, and its suite must have a case that observes `noElement`.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8121@895fbfa8576bb5ae5a36799056ec8a0727654a6a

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
