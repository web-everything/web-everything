---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:tools/live-adapters/open-texts.mjs", "we:tools/live-adapters/send.mjs", "we:tools/live-adapters/adapters/sessionmap.mjs", "we:tools/live-adapters/__tests__/open-texts.test.mjs", "we:tools/live-adapters/__tests__/send.test.mjs", "we:tools/live-adapters/adapters/__tests__/sessionmap.test.mjs"]
dateOpened: "2027-01-01"
tags: []
---

# Prevention — Add a deterministic equivalence test covering short normalized entries at both word boundaries and interi… (from plateauapp/plateau-app#441 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this PR's latest advisory review named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:tools/live-adapters/open-texts.mjs` — Add a deterministic equivalence test covering short normalized entries at both word boundaries and interior positions.
2. `we:tools/live-adapters/send.mjs:956` — Gate withdrawal behavior with integration cases for absent options, absent name arrays, and explicit arrays, asserting both outgoing payloads and stored text after withdrawal.
3. `we:tools/live-adapters/send.mjs:1102` — Extend the parameterised test 'of %s: a word taken off is in nothing that is sent' to also run each text-bearing kind with openTexts naming no kind and the older switches on. Or ask the openHold list in one place, directly before every delivery.
4. `we:tools/live-adapters/adapters/sessionmap.mjs:29` — Add table cases for a tagged file name and an unlisted ending to the modelName test, and refuse a listed ending also where a colon follows it.

Idempotency key (do not edit): approval-prevention-key:plateauapp/plateau-app#441@bc9187d48ec57a785b36a7ad9ba044b8c3d7efb5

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
