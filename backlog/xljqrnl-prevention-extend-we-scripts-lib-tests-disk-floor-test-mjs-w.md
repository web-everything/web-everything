---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/lib/disk-floor.mjs", "we:scripts/conveyor/verify-dispatch.mjs", "we:scripts/lane-pool.mjs", "we:scripts/lib/__tests__/disk-floor.test.mjs", "we:scripts/conveyor/__tests__/verify-dispatch.test.mjs", "we:scripts/__tests__/lane-pool.test.mjs"]
dateOpened: "2026-12-23"
tags: []
---

# Prevention — Extend we:scripts/lib/__tests__/disk-floor.test.mjs with a required parameterized test named 'set… (from web-everything/web-everything#7932 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/lib/disk-floor.mjs:145` — Extend we:scripts/lib/__tests__/disk-floor.test.mjs with a required parameterized test named 'settings errors preserve saved thresholds with on, empty, and malformed environment switches', asserting admission remains held below the saved threshold and explicit off still admits.
2. `we:scripts/lib/disk-floor.mjs:41` — Add required tests in we:scripts/lib/__tests__/disk-floor.test.mjs named 'failed readings are cached until 60000 ms' and 'unchanged state is written at most once per 60000 ms'; assert respective read and write counts remain one before expiry and become two at expiry.
3. `we:scripts/conveyor/verify-dispatch.mjs:869` — Add one table-driven test that sets WE_DISK_FLOOR=on with a huge WE_DISK_FLOOR_MIN_FREE_GIB and a temporary WE_DISK_FLOOR_STATE_DIR, primes the cached reading, and calls each gate WITHOUT injecting diskFloor, asserting a disk-floor refusal. Back it with a check:standards rule that every non-test module importing diskFloorAdmission appears in that table.
4. `we:scripts/lane-pool.mjs:2182` — Put the floor question in one shared helper that both growth paths call before cloning a brand-new lane, with a lane-pool-acquirable-growth-cap test that runs `provision --acquirable` below the floor and asserts no new lane. If explicit provisioning is meant to be exempt, state that in the we:scripts/lib/disk-floor.mjs header and pin it with a test.
5. `we:scripts/lib/disk-floor.mjs` — Add a deterministic parameterized regression test for absent, empty, malformed, and recognized-off environment values with unreadable settings and a saved enabled floor; require continued refusal except for recognized off values.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#7932@9ab3750fbd2ee83d4affcbcccbace2eb91f1f764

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
