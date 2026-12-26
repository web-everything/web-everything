---
kind: story
size: 3
status: open
scope: ["we:scripts/lane-pool.mjs", "we:backlog/8776-the-lane-save-carries-the-last-three-rare-folder-layouts-or.md", "we:scripts/__tests__/lane-pool-reclaim.test.mjs", "we:scripts/__tests__/lane-pool.test.mjs"]
dateOpened: "2026-12-26"
tags: []
---

# Prevention — Add a deterministic regression requiring recovery of the original annotated-tag object after any… (from web-everything/web-everything#8112 review)

Filed mechanically by the unattended review loop (#2749) — every finding below reduced web-everything/web-everything#8112's review (reviewed head `ab7c534db4fd6ee246b671862a632af735b49e1a`) to prevention-outstanding by naming a guard neither captured nor filed:

1. `we:scripts/lane-pool.mjs:5785` — Add a deterministic regression requiring recovery of the original annotated-tag object after any permitted removal, including tags pointing to commits already on origin.
2. `we:scripts/lane-pool.mjs:5708` — Use one failure-aware query accessor across both passes and add a deterministic barrier test that makes the first origin query fail during the final recheck, asserting no candidate is removed.
3. `we:backlog/8776-the-lane-save-carries-the-last-three-rare-folder-layouts-or.md:24` — Add the named positive case to the planned executable test mapping, asserting successful salvage and preservation of ordinary lane content.
4. `we:scripts/lane-pool.mjs:5712` — Add a table test that uses the existing LANE_POOL_TRIM_TEST_BARRIER at 'evaluated' and adds a stash, tag, stopped merge, hiding setting and worktree edit mid-run. Longer term, use one shared list of keep reasons for both looks, so they cannot drift apart.
5. `we:scripts/lane-pool.mjs:5737` — Call laneMayHideWork(path) at the start of worktreeHoldsWork, and add a linked-worktree variant to the HIDING test table.
6. `we:scripts/lane-pool.mjs:5766` — Count refs/remotes/* like other refs against main and origin's live branch list, or at least name such a lane in the report. Add a test row for a foreign remote ref and one for a dropped origin branch.
7. `we:scripts/lane-pool.mjs:2742` — Use `hidingLaneSettings(listing ?? after)`, and add a test whose git wrapper fails the first settings read of the cleaning step.
8. `we:scripts/lane-pool.mjs:6015` — Add a deterministic command-counting regression test covering both zero-query and multiple-demand cases to the existing test gate.
9. `we:scripts/__tests__/lane-pool-reclaim.test.mjs` — Add the two deterministic invocation-count tests to the required lane test suite, covering multiple eligible lanes and the default clean-lane path.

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
