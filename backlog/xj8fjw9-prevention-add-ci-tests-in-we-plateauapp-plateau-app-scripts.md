---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/lib/test-start-setup.mjs", "we:scripts/lib/test-start.mjs", "we:scripts/live-machine-names.test.mjs", "we:scripts/lib/moved-clock.mjs", "we:scripts/lib/__tests__/test-start-setup.test.mjs", "we:scripts/lib/__tests__/test-start.test.mjs", "we:scripts/lib/__tests__/moved-clock.test.mjs"]
dateOpened: "2026-12-31"
tags: []
---

# Prevention — Add CI tests in we:plateauapp/plateau-app/scripts/lib/test-start-setup.test.mjs named 'leaves clocks and… (from plateauapp/plateau-app#415 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/lib/test-start-setup.mjs:9` — Add CI tests in we:plateauapp/plateau-app/scripts/lib/test-start-setup.test.mjs named 'leaves clocks and environment unchanged when unset' and 'aligns parent, child, file, and commit timestamps when configured'; separately assert that elapsed time continues advancing.
2. `we:scripts/lib/test-start.mjs:8` — Add a CI test in we:plateauapp/plateau-app/scripts/lib/test-start.test.mjs named 'preserves daytime starts and advances last-hour starts to midnight', with explicit inputs before, at, and after 23:00 UTC, asserting the exact result, no backward movement, and an uninterrupted subsequent hour.
3. `we:scripts/live-machine-names.test.mjs:355` — Add a CI test in we:plateauapp/plateau-app/scripts/live-machine-names.test.mjs named 'withholds names through the final sender tick before cooldown expiry'; advance timers through the remaining pre-expiry interval, assert no named delivery, then advance beyond expiry and assert delivery.
4. `we:scripts/lib/test-start.mjs:8` — Add a small unit test for `dayNotEnding` with fixed times: 22:59 unchanged, 23:00 and 23:59 giving the next midnight. As a gate, a check that every export in scripts/lib whose comment states a guarantee is imported by a dedicated test.
5. `we:scripts/lib/moved-clock.mjs:14` — Add a test that starts a child process with the moved-clock import and a known offset, and asserts its `Date.now()`, the mtime of a file it writes and a `utimes` round trip, plus one that a bad value throws. As a gate, a check that every PLATEAU_TEST_* setting read in scripts/ is named in some *.test.mjs.
6. `we:scripts/lib/moved-clock.mjs:14` — Add a small named clock-contract suite with observable assertions for each guarantee and make it a required test gate.
7. `we:scripts/lib/test-start.mjs:8` — Add a table-driven boundary test to the required test gate, asserting exact returned timestamps, forward-only movement, and the promised remaining hour.
8. `we:scripts/lib/test-start-setup.mjs:9` — Add a deterministic helper contract suite covering explicit and default settings, parent/child agreement, timestamp round trips, and advancing time; run it in the standard test gate.
9. `we:scripts/lib/test-start.mjs:8` — Add a deterministic table-driven UTC boundary test to the standard test gate.

Idempotency key (do not edit): approval-prevention-key:plateauapp/plateau-app#415@62c9e3974ae79d837ba771e257d5b9d8745f71b0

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
