---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/conveyor/__tests__/stand-down-answer.test.mjs"]
dateOpened: "2026-12-01"
tags: []
---

# Prevention — Add one combined-path test that counts /git/commits/ calls. A cheap gate is a test-plan lint that… (from web-everything/web-everything#7743 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/conveyor/__tests__/stand-down-answer.test.mjs` — Add one combined-path test that counts `/git/commits/` calls. A cheap gate is a test-plan lint that requires a test for every 'at most N reads' claim in the .md.
2. `we:scripts/conveyor/__tests__/stand-down-answer.test.mjs` — Add a deterministic regression test submitting two eligible id/digest pairs in both orders and asserting identical successful preview results.
3. `we:scripts/conveyor/__tests__/stand-down-answer.test.mjs` — Add a deterministic equality-boundary test asserting eligible: true and a non-null digest.
4. `we:scripts/conveyor/__tests__/stand-down-answer.test.mjs` — Add a deterministic CLI preview test supplying two eligible pairs in reverse order and asserting successful preview with no writes.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#7743@5c63ca69bdcef4b74da7c937e7e367f965773f4a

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
