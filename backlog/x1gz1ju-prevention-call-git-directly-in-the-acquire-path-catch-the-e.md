---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/lane-pool.mjs", "we:scripts/operations/probation-heal-run.mjs", "we:backlog/8776-the-lane-save-carries-the-last-three-rare-folder-layouts-or.md", "we:scripts/__tests__/lane-pool.test.mjs", "we:scripts/operations/__tests__/probation-heal-run.test.mjs"]
dateOpened: "2027-01-02"
tags: []
---

# Prevention — Call git directly in the acquire path, catch the error and pass HOST_FAILED when failedForTheHost… (from web-everything/web-everything#8368 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this PR's latest advisory review named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/lane-pool.mjs:3142` — Call git directly in the acquire path, catch the error and pass HOST_FAILED when failedForTheHost(e) is true. Add a case to we:lane-pool-config-steers.test.mjs that kills the tracking write and expects no .acquire-refused mark and no pool growth. A check:standards rule can refuse `tryGit(...) === null` followed by refuseLane without a host-failure check.
2. `we:scripts/lane-pool.mjs:847` — One shared helper for 'this refusal skips the clone', plus a check:standards rule that refuses a bare `!e?.laneLocalRefusal` rethrow in we:scripts/lane-pool.mjs.
3. `we:scripts/lane-pool.mjs:3142` — Write the acquire-reset journal line directly after the checkout, before the tracking step and the clean. Pin it with a case in we:lane-pool-config-steers.test.mjs that forces a reset over an unpushed commit with a failing tracking write and expects the journal line with the old commit.
4. `we:scripts/lane-pool.mjs:2875` — Exempt only object-shaped names (two hex characters then a hash, or pack/pack-*), and add rows for modules/objects/logs/HEAD and objects/info/alternates to the 'does not use a lane with a %s at .git/%s' table.
5. `we:scripts/lane-pool.mjs:6853` — Let notPartOfFetch return the proven commit and reset to that, plus a check:standards rule that refuses `reset --hard` or `checkout -B` with a refs/remotes/origin/ name in we:scripts/lane-pool.mjs.
6. `we:scripts/operations/probation-heal-run.mjs:577` — Put GIT_WORK_TREE into the one environment that both realIo functions use for every git call in a lane, with a test that diffText and commit ignore core.worktree.
7. `we:scripts/lane-pool.mjs:2992` — A case in we:lane-pool-config-steers.test.mjs where a git stand-in plants a link at .git/modules/a/b/config during the fetch and the reset must be refused.
8. `we:backlog/8776-the-lane-save-carries-the-last-three-rare-folder-layouts-or.md` — The check:standards rule the card describes as owed: look up every quoted test name of a closing card in the named file and fail when it is missing.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8368@219043540a13d2fe30dcf40b3c9a046d29c83f8c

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
