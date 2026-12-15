---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/operations/__tests__/gate-ledger-window.test.mjs"]
dateOpened: "2026-12-15"
tags: []
---

# Prevention — Add a contract test that imports DEFAULT_GH_CALL_LOG_MAX_BYTES from we:gh-throttle.mjs and the re… (from web-everything/web-everything#7869 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/operations/__tests__/gate-ledger-window.test.mjs:35` — Add a contract test that imports DEFAULT_GH_CALL_LOG_MAX_BYTES from we:gh-throttle.mjs and the reader's cap (exported) and asserts the reader can accept a file rotated at the default threshold, or that explicitly pins the ledger-oversize refusal as intended.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#7869@29735299e5bbaff163bc9f1737f7deb14e7f9d76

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
