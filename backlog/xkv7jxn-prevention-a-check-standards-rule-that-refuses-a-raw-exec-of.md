---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/lib/host-load.mjs", "we:scripts/lib/lane-git-hardening.mjs", "we:scripts/lane-pool.mjs", "we:scripts/lib/__tests__/host-load.test.mjs", "we:scripts/lib/__tests__/lane-git-hardening.test.mjs", "we:scripts/__tests__/lane-pool.test.mjs"]
dateOpened: "2027-01-01"
tags: []
---

# Prevention — A check:standards rule that refuses a raw exec of git with a lane folder as cwd unless it goes th… (from web-everything/web-everything#8170 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this PR's latest advisory review named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/lib/host-load.mjs:213` — A check:standards rule that refuses a raw exec of `git` with a lane folder as cwd unless it goes through the guarded lane wrapper, plus a test that a lane-set gc.repackFilterTo and a linked .git write nothing outside during `gc`.
2. `we:scripts/lib/lane-git-hardening.mjs:1190` — Have the lane health watch count and report lanes refused only for an unknown setting, so that the list is extended from evidence before the pool shrinks.
3. `we:scripts/lane-pool.mjs:3843` — Extend the existing source scan in we:lane-pool-config-steers.test.mjs ('hands git no status or diff without it') to refuse the text `--ignore-submodules=none` in comments of the scanned lane files.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8170@0999bc59e291b6fba70121afcde910d02caf1abe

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
