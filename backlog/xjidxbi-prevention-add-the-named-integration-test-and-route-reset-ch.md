---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/lane-pool.mjs", "we:scripts/lib/lane-card-salvage.mjs", "we:scripts/lib/health-watch-lane-scan.mjs", "we:scripts/__tests__/lane-pool.test.mjs", "we:scripts/lib/__tests__/lane-card-salvage.test.mjs", "we:scripts/lib/__tests__/health-watch-lane-scan.test.mjs"]
dateOpened: "2026-12-29"
tags: []
---

# Prevention — Add the named integration test and route reset/checkout through a guarded-write helper, with a de… (from web-everything/web-everything#8170 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this PR's latest advisory review named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/lane-pool.mjs:838` — Add the named integration test and route reset/checkout through a guarded-write helper, with a deterministic source check rejecting bypasses.
2. `we:scripts/lane-pool.mjs:315` — Add a case that sets core.worktree just before the reset or checkout runs (after: false) with a tracked file of the same name in the other folder. Also make the recording git in lane-pool-git-diet fail when a reset, clean or checkout in a lane has no GIT_WORK_TREE.
3. `we:scripts/lane-pool.mjs:6673` — Add 'reclaim --salvage' to that table, with a setting that arrives after the save. A check:standards rule could also require every reset --hard or checkout in we:scripts/lane-pool.mjs to follow a scrubClaimedLaneConfig call that passes refuse.
4. `we:scripts/lane-pool.mjs:830` — Assert in host-overload-guard that the settings check is also called with 'before sibling reset' ahead of the checkout. The same check:standards rule for resets and checkouts would cover this place too.
5. `we:scripts/lib/lane-card-salvage.mjs:69` — Add the card save to the 'status read of %s runs no program that the lane names' table, and extend the LANE_CODE source scan so that a status call in a lane must use laneEnvWithoutOwnFilters.
6. `we:scripts/lib/health-watch-lane-scan.mjs:205` — Add a 160644 entry to the submodule case in we:health-watch-lane-scan.test.mjs, and a check:standards rule that forbids comparing index modes with the literal text '160000 ' outside the shared helper.
7. `we:scripts/lane-pool.mjs:803` — Skip the sibling with a message when its pool address is unknown, and add a host-overload-guard case with a missing primary that asserts no fetch, reset or build. Making scrubClaimedLaneConfig refuse an explicit null origin would cover the whole class.
8. `we:scripts/lane-pool.mjs:836` — Add the named regression test with a Git shim that installs a smudge filter after checkout, forces reset to rewrite a tracked file, and asserts that the filter marker remains absent.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8170@608d100d73ddc3c985f821239a8fbfbcf1534a3e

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
