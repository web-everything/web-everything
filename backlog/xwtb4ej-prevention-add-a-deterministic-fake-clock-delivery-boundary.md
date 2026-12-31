---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:worker.js", "we:./__tests__/worker.test.mjs"]
dateOpened: "2026-12-31"
tags: []
---

# Prevention — Add a deterministic fake-clock delivery-boundary test to the test gate, covering failed store notificatio… (from plateauapp/plateau-app#413 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this PR's latest advisory review named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:worker.js:13` — Add a deterministic fake-clock delivery-boundary test to the test gate, covering failed store notification and asserting that expired sockets receive no subsequent changes.
2. `we:worker.js:13` — Add a deterministic fake-clock test to the normal test gate that checks delivery before expiry and no delivery at or after ten minutes when store notification fails.
3. `we:worker.js:13` — Add a deterministic socket-lifetime test that prevents closure confirmation, advances to the deadline, triggers a change, and asserts no further notification delivery.

Idempotency key (do not edit): approval-prevention-key:plateauapp/plateau-app#413@895cb71cd504836fe9437a2b64bf690445fc3bb4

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
