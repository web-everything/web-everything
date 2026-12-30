---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/conveyor/convert-advisory-dispatch.mjs", "we:scripts/conveyor/standing-ruling-mark.mjs", "we:scripts/conveyor/load-flake-reverify.mjs", "we:scripts/conveyor/standing-ruling-io.mjs", "we:scripts/conveyor/__tests__/convert-advisory-dispatch.test.mjs", "we:scripts/conveyor/__tests__/standing-ruling-mark.test.mjs", "we:scripts/conveyor/__tests__/load-flake-reverify.test.mjs", "we:scripts/conveyor/__tests__/standing-ruling-io.test.mjs"]
dateOpened: "2026-12-29"
tags: []
---

# Prevention — Add a deterministic caller-level test injecting a failed account lookup and asserting that conver… (from web-everything/web-everything#8172 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/conveyor/convert-advisory-dispatch.mjs:617` — Add a deterministic caller-level test injecting a failed account lookup and asserting that conversion dispatch and writes are never reached.
2. `we:scripts/conveyor/standing-ruling-mark.mjs:35` — Add a table test that runs verifyStandingRuling, verifyExitContinueRuling and verifyPreviewDelegation with a listed login carrying no number and a wrong number, for both author and editor. As a durable gate, a check:standards rule could require every caller of ourAccount/accountFacts to have a same-login, wrong-number case.
3. `we:scripts/conveyor/load-flake-reverify.mjs:333` — Extend we:comment-accounts-wiring.test.mjs to the three remaining callers. As a deterministic gate, a check:standards rule could refuse a non-test call to enrichPrsWithCompleteComments that does not state `accounts` explicitly (a reader, or null with a reason).
4. `we:scripts/conveyor/standing-ruling-io.mjs:38` — Add the author selection to the existing field list in we:preview-delegation-ruling.test.mjs, or have the fake gh return only the fields the query selects, so a dropped field fails the verifier test.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8172@397fafd36c378453d22c8abc616953dc6ef3a237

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
