---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/operations/__tests__/daemon-host-gate.test.mjs"]
dateOpened: "2026-12-25"
tags: []
---

# Prevention — Add a deterministic named test asserting REAL_LIFETIME_MS REAL_TEST_MS. (from web-everything/web-everything#8051 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/operations/__tests__/daemon-host-gate.test.mjs:34` — Add a deterministic named test asserting REAL_LIFETIME_MS > REAL_TEST_MS.
2. `we:scripts/operations/__tests__/daemon-host-gate.test.mjs:34` — Add a deterministic check beside the constants: expect(REAL_LIFETIME_MS).toBeGreaterThan(REAL_TEST_MS) and expect(REAL_TEST_MS).toBeGreaterThan(3 * REAL_WAIT_MS), or derive the lifetime and the limit from REAL_WAIT_MS. A check:standards rule could cover the class by requiring a literal keepAliveScript maxLifetimeMs to exceed the timeout of its test.
3. `we:scripts/operations/__tests__/daemon-host-gate.test.mjs` — Add a deterministic named test asserting that the fixture lifetime exceeds the real-process test timeout.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8051@42ed84e183bb594c5a9cba037c570eb6de197626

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
