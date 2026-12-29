---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/operations/__tests__/review-waits-for-claude-limit.test.mjs", "we:scripts/lib/claude-limit-hold.mjs", "we:scripts/operations/cli-adapter.mjs", "we:scripts/lib/__tests__/claude-limit-hold.test.mjs", "we:scripts/operations/__tests__/cli-adapter.test.mjs"]
dateOpened: "2026-12-29"
tags: []
---

# Prevention — Add a deterministic account-switch regression test seeded with multiple attempts and an increased… (from web-everything/web-everything#8173 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/operations/__tests__/review-waits-for-claude-limit.test.mjs` — Add a deterministic account-switch regression test seeded with multiple attempts and an increased pause, asserting that the new account receives tries 1 and the initial retry interval.
2. `we:scripts/lib/claude-limit-hold.mjs:152` — Add a named test with a future mtime and a held lock that asserts the hold ends within an hour of the first look, or treat a future mtime as having no usable age. File it as a card.
3. `we:scripts/lib/claude-limit-hold.mjs:193` — Add a named test that writes a newer hold while the lock is held and asserts gate() waits. A mutation check over changed catch branches in this module would catch the whole class. File it as a card.
4. `we:scripts/operations/cli-adapter.mjs:1301` — In `waits, with the answer kept, when another refusal is recorded during the try`, also assert that the stored heads contain PR 1234 with one failure. File it as a card.
5. `we:scripts/lib/claude-limit-hold.mjs:154` — Add a named test with a sound `until`, a future `refusedAt` and a held lock that asserts the original reset time is kept, and cap only the fields the clamp changed. File it as a card.
6. `we:scripts/operations/__tests__/review-waits-for-claude-limit.test.mjs` — Extend the named regression test with an old hold having elevated tries and a longer nextAt, then assert the new account receives the initial tries and pause; run it in the automated test gate.
7. `we:scripts/operations/__tests__/review-waits-for-claude-limit.test.mjs` — Add a deterministic regression test named 'discards accumulated retry pauses when the account changes': establish an old hold with multiple retries and an extended pause, switch accounts, and assert tries resets to 1 and nextAt resets to the initial pause.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8173@736bac267530c74a53bd1b0fe0401aca7cb1fbd3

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
