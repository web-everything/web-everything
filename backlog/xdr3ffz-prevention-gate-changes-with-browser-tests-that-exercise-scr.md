---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:src/plateau/shell.ts", "we:src/plateau/data/data.css", "we:tests/e2e/phone.spec.ts", "we:src/plateau/phone-frame.test.ts", "we:src/plateau/data/data-screen.ts", "we:src/plateau/__tests__/shell.test.mjs", "we:src/plateau/data/__tests__/data-screen.test.mjs"]
dateOpened: "2026-12-24"
tags: []
---

# Prevention — Gate changes with browser tests that exercise scrolling over the backdrop, summary, and panel, asserting… (from plateauapp/plateau-app#311 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:src/plateau/shell.ts` — Gate changes with browser tests that exercise scrolling over the backdrop, summary, and panel, asserting both preserved document offsets and usable panel scrolling.
2. `we:src/plateau/data/data.css:344` — Add a required browser test named 'shows warnings exactly where required on phone and desktop' with explicit visible/hidden assertions.
3. `we:tests/e2e/phone.spec.ts` — Add a required browser test named 'dims the page behind each phone menu' asserting a visible, nontransparent backdrop for both menus.
4. `we:src/plateau/phone-frame.test.ts` — Parameterize the existing named test across warning and error tones, placing each after three ordinary figures and asserting it is not marked extra.
5. `we:src/plateau/data/data-screen.ts:249` — Add a registry-wide test: for every view with leadsWithMark, make mount and update throw, then assert that .pl-alarm has no data-said-below.
6. `we:src/plateau/data/data-screen.ts:248` — Make the omission case in we:src/plateau/phone-frame.test.ts an it.each over every `why` value (private, shortened, not-listed), with the expected result for each, and record the reason for the private exception.
7. `we:src/plateau/shell.ts` — Add a deterministic history-race regression test that closes a menu, immediately navigates, awaits the pending popstate, and asserts the destination and closed-menu state.
8. `we:tests/e2e/phone.spec.ts` — Gate the phone browser suite on explicit computed-visibility assertions for warning suppression and its exceptions.

Idempotency key (do not edit): approval-prevention-key:plateauapp/plateau-app#311@17b47a4d1c9cf6be46b136e43e367540251d7d2e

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
