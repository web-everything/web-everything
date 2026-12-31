---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:live-hosted.js", "we:./__tests__/live-hosted.test.mjs"]
dateOpened: "2026-12-31"
tags: []
---

# Prevention — Add a deterministic regression test that installs a later alarm, records an ended sign-in, and asserts cl… (from plateauapp/plateau-app#420 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this PR's latest advisory review named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:live-hosted.js:1041` — Add a deterministic regression test that installs a later alarm, records an ended sign-in, and asserts cleanup at the ten-minute deadline while unrelated stored data remains available.
2. `we:live-hosted.js:991` — Add a case to we:scripts/live-socket.test.mjs that holds `storage.get('ended')` open, runs PUT /signed-out/<mark> to its 204, then releases the read and asserts that no socket was accepted.
3. `we:live-hosted.js:1056` — Add three cases: two marks with different end times and one ring between them, asserting getAlarm() equals the later end; a tidy with a past alarm still reported; and a socket whose close throws with readyState 3, asserting 204.
4. `we:live-hosted.js:1043` — Add a deterministic regression test covering absent, earlier, and later existing alarms, asserting the earliest required deadline and expired-mark removal.

Idempotency key (do not edit): approval-prevention-key:plateauapp/plateau-app#420@2db87b2bce74984713f11ed1c6dfd3e6fc11c785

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
