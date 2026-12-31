---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:src/_data/intents/collection-operations.json", "we:src/_includes/block-descriptions/stepper.njk"]
dateOpened: "2026-12-31"
tags: []
---

# Prevention — Add a required pagination interaction test that verifies visibility and a single announcement aft… (from web-everything/web-everything#8243 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:src/_data/intents/collection-operations.json:107` — Add a required pagination interaction test that verifies visibility and a single announcement after a page change, parameterized over placement inside and outside navigation.
2. `we:src/_includes/block-descriptions/stepper.njk:21` — Add a deterministic example-validation gate that extracts the signup form and verifies its effective submission method and action.
3. `we:src/_includes/block-descriptions/stepper.njk:21` — Add a check:standards rule that decodes the code samples in src/_includes/block-descriptions and fails on a form that sends itself (requestSubmit, submit or a submit button) without method="post", unless it is marked as a search form.
4. `we:src/_data/intents/collection-operations.json:107` — Add a deterministic conformance case asserting visible range text and exactly one announcement update per page change, and require behavioral contract changes to reference named cases.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8243@270781512af4156a630f351813b5f2b200bea775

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
