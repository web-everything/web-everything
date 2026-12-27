---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:conformance-vectors/__tests__/input-family.fixture.ts", "we:conformance-vectors/__tests__/record-list.fixture.ts", "we:conformance-vectors/__tests__/notification.fixture.ts"]
dateOpened: "2026-12-27"
tags: []
---

# Prevention — Extend the named tiny-step regression test with decimal-string inputs at 100 and 101 fractional d… (from web-everything/web-everything#8130 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:conformance-vectors/__tests__/input-family.fixture.ts:54` — Extend the named tiny-step regression test with decimal-string inputs at 100 and 101 fractional digits, asserting successful stepping and the resulting numeric and written values; run it as a deterministic test gate.
2. `we:conformance-vectors/__tests__/record-list.fixture.ts:108` — Add a record-list case with `link-refused` and `link: null` beside a title element that is a link, expecting it kept out, plus a faulty sample 'lets null lift the refusal of the attribute'. The existing test 'fails the cases of its line and no other' then gates it. If null is meant to lift the refusal, state that in RL-2 and pin it with the same case.
3. `we:conformance-vectors/__tests__/notification.fixture.ts:160` — Add the reverse order to the same test, and make up ids from something a page cannot write as text, such as a unique prefix per run; or word the promise as 'an id already given'.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8130@77b6e187bcb2d8b11072b4165bd866f3305f97ce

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
