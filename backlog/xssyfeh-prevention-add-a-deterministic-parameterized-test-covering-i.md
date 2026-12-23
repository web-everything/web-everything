---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/lib/disk-floor.mjs", "we:scripts/conveyor/__tests__/verify-dispatch.test.mjs", "we:scripts/conveyor/verify-dispatch.mjs", "we:scripts/lib/__tests__/disk-floor.test.mjs"]
dateOpened: "2026-12-23"
tags: []
---

# Prevention — Add a deterministic parameterized test covering invalid environment switches with default setting… (from web-everything/web-everything#7932 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/lib/disk-floor.mjs:95` — Add a deterministic parameterized test covering invalid environment switches with default settings and with unreadable preferences plus saved enabled state; distinguish recognized overrides from invalid input.
2. `we:scripts/lib/disk-floor.mjs:145` — Add a deterministic on/off/on lifecycle test using one memory instance, asserting admission above the minimum after intentional reset.
3. `we:scripts/conveyor/__tests__/verify-dispatch.test.mjs:1463` — Add a deterministic test with existing in-flight work and a pending request in both dispatch modes; assert the running entry survives, no cancellation occurs, and only the pending request is deferred.
4. `we:scripts/conveyor/verify-dispatch.mjs:869` — Add one table-driven test that sets WE_DISK_FLOOR=on, a huge WE_DISK_FLOOR_MIN_FREE_GIB and a temp WE_DISK_FLOOR_STATE_DIR, then calls each entry point with no injected floor and expects signal 'disk-floor'. Test gateHost, and cutoverDecision in enforce mode, separately. A check:standards rule could also require every declared start gate to reference diskFloorAdmission.
5. `we:scripts/lib/disk-floor.mjs:152` — Add two assertions next to 'switching the floor off on purpose ends the hold and removes the old state': the file survives WE_DISK_FLOOR=off, and it survives unreadable settings.
6. `we:scripts/lib/disk-floor.mjs:143` — Have loadDiskFloorSettings return the parsed switch and use it for `switchedOff`. Treat an unrecognised non-empty value as an invalid switch, the same as the preferences typo. Add a table test over '', 'yes', 'off' and unset, with readable and unreadable preferences.
7. `we:scripts/lib/disk-floor.mjs:104` — Use one shared isCi(env) helper with the true|1 rule and add a lint against bare `env.CI` truthiness. Have the health-watch CLI report an ignored floor as off when it runs outside a test.
8. `we:scripts/lib/disk-floor.mjs:5` — Add the named regression test to the automated suite, asserting that an existing gate remains tracked, receives no cancellation, and completes normally while a pending request stays deferred.
9. `we:scripts/lib/disk-floor.mjs` — Extend the named settings test with malformed, nonempty environment switches on an unconfigured host, asserting that the floor remains enabled.
10. `we:scripts/lib/__tests__/disk-floor.test.mjs` — Add a deterministic lifecycle regression test with an active job, a newly held floor, and assertions that the active job completes while pending work remains deferred.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#7932@07b5378d6d29454dedaa4e2312e60c088c348cb1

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
