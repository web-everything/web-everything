---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/ci/fetch-main-history.sh"]
dateOpened: "2026-12-25"
tags: []
---

# Prevention — Add a deterministic, clock-scaled test using the production default that asserts a stalled TLS at… (from web-everything/web-everything#8011 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/ci/fetch-main-history.sh:117` — Add a deterministic, clock-scaled test using the production default that asserts a stalled TLS attempt reaches a second fetch within the outer step budget, including backoff.
2. `we:scripts/ci/fetch-main-history.sh:117` — Add a test that reads timeout-minutes of every workflow step calling we:scripts/ci/fetch-main-history.sh and asserts that the default cap plus the first retry delay leaves time for a second attempt. Alternatively, raise the step limit or bound the handshake separately, and pin that relation.
3. `we:scripts/ci/fetch-main-history.sh:117` — In the budget test, also record and assert the `-k` value, or add a case whose fake git ignores SIGTERM and must still be ended and retried.
4. `we:scripts/ci/fetch-main-history.sh` — Add a deterministic, scaled-clock test using production timeout defaults and the enclosing step deadline, asserting that a stalled handshake permits a second attempt before cancellation.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8011@29672a1fe2193b8c4fc0f53e85f9494b9362798b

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
