---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/lib/disk-floor.mjs", "we:scripts/conveyor/health-watch.mjs", "we:skills-src/conveyor/review-daemon.mjs", "we:scripts/conveyor/pr-live-owner-watch-io.mjs", "we:scripts/lib/__tests__/disk-floor.test.mjs", "we:scripts/conveyor/__tests__/health-watch.test.mjs", "we:skills-src/conveyor/__tests__/review-daemon.test.mjs", "we:scripts/conveyor/__tests__/pr-live-owner-watch-io.test.mjs"]
dateOpened: "2026-12-23"
tags: []
---

# Prevention — Add a deterministic parity test comparing report and admission decisions across saved thresholds,… (from web-everything/web-everything#7932 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/lib/disk-floor.mjs:195` — Add a deterministic parity test comparing report and admission decisions across saved thresholds, unreadable settings, and explicit overrides.
2. `we:scripts/lib/disk-floor.mjs:103` — Add a deterministic environment-switch matrix covering valid, absent, empty, and malformed values with host configuration absent and enabled.
3. `we:scripts/conveyor/health-watch.mjs:1350` — Add a named health-watch tick test that runs tick() with an injected disabled floor and asserts an open `disk-floor` subject. For the class: a check:standards rule that each call site listed in the disk-floor module header has a named wiring test.
4. `we:skills-src/conveyor/review-daemon.mjs:1504` — One table-driven test that sets WE_DISK_FLOOR=on with a huge WE_DISK_FLOOR_MIN_FREE_GIB and a temporary state dir, then calls each gate WITHOUT injecting diskFloor and expects a disk-floor refusal, as the gateLaunch case in we:disk-floor.test.mjs already does.
5. `we:scripts/lib/disk-floor.mjs:145` — Add a named test for unreadable settings with no saved state that pins the chosen answer and requires a log line. An existing operator preferences file that fails to parse could hold instead of admit.
6. `we:scripts/conveyor/pr-live-owner-watch-io.mjs:371` — A check:standards rule that every production caller of dispatchReviewByMode, dispatchReviewJob or dispatchManualPass either asks diskFloorAdmission (directly or through a gate) or is on a named exemption list, for example an operator's manual dispatch.
7. `we:scripts/lib/disk-floor.mjs` — Add a deterministic test in we:scripts/lib/__tests__/disk-floor.test.mjs with a throwing logger, asserting unchanged hold and resume results.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#7932@f03ad788a4622f28c5ae0687d81f0202e5c75ab4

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
