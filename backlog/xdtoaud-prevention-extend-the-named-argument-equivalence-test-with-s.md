---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/lib/lane-git-hardening.mjs", "we:scripts/lane-pool.mjs", "we:scripts/codex-direct-task.mjs", "we:scripts/lib/__tests__/lane-git-hardening.test.mjs", "we:scripts/__tests__/lane-pool.test.mjs", "we:scripts/__tests__/codex-direct-task.test.mjs"]
dateOpened: "2026-12-30"
tags: []
---

# Prevention — Extend the named argument-equivalence test with -S and -G values beginning with --ignore-submodul… (from web-everything/web-everything#8170 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/lib/lane-git-hardening.mjs:476` — Extend the named argument-equivalence test with -S and -G values beginning with --ignore-submodules, and make option removal preserve operands.
2. `we:scripts/lane-pool.mjs:5504` — Add `remove` and `remove --force` rows to the folded-index `it.each` in we:lane-pool-review-points.test.mjs. Build that table from one shared list of destructive commands crossed with every non-null nestedRepositoryState value, so a new state or command without a row fails.
3. `we:scripts/lane-pool.mjs:1829` — Add a test with a git stand-in that writes a live lease into lane 2 during `fetch`, then assert that HEAD and files are unchanged and the text says `taken during the fetch`. As a class guard, add a soak break under scripts/conveyor/soak/breaks that removes the post-fetch check and must be caught.
4. `we:scripts/lane-pool.mjs:6502` — Extend the origin-gone test to an `it.each` over reclaim, reclaim --override and reclaim --salvage, asserting an unchanged HEAD and the text `origin cannot be fetched`.
5. `we:scripts/lib/lane-git-hardening.mjs:69` — Add a table test over LANE_GIT_CONFIG_PINS that needs one behaviour case or an exact expected entry for every key, so adding or dropping a pin without touching the table fails.
6. `we:scripts/lane-pool.mjs:2805` — Make foreignGitDir also refuse when lstat shows config, config.worktree, index, HEAD, refs, objects, packed-refs or logs under .git as a symbolic link. Add one `it.each` row per name to the `a lane whose git folder is not its own` tests.
7. `we:scripts/codex-direct-task.mjs:663` — Use isRepositoryMode here, and add a check:standards rule that refuses a literal `160000` comparison in scripts outside we:scripts/lib/lane-git-hardening.mjs.
8. `we:scripts/lib/lane-git-hardening.mjs` — Add a deterministic missing-index classifier test and the named --no-reset acquisition regression test, requiring an explicit unsafe result before hand-out.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8170@df31c97172fea522c8167ba717e4634f6ca91eec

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
