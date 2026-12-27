---
kind: story
size: 3
status: open
scope: ["we:scripts/lane-pool.mjs", "we:scripts/lib/lane-salvage.mjs", "we:backlog/8776-the-lane-save-carries-the-last-three-rare-folder-layouts-or.md", "we:scripts/__tests__/lane-pool.test.mjs", "we:scripts/lib/__tests__/lane-salvage.test.mjs"]
dateOpened: "2026-12-27"
tags: []
---

# Prevention — Add a required regression test that creates a unique annotation on an origin-reachable commit and… (from web-everything/web-everything#8112 review)

Filed mechanically by the unattended review loop (#2749) — every finding below reduced web-everything/web-everything#8112's review (reviewed head `1f33ef633aaa8e81f7034445b9f48df32ecf5f6e`) to prevention-outstanding by naming a guard neither captured nor filed:

1. `we:scripts/lane-pool.mjs` — Add a required regression test that creates a unique annotation on an origin-reachable commit and asserts either lane retention or byte-for-byte restoration of the tag object after deletion.
2. `we:scripts/lane-pool.mjs` — Gate the trim suite on a counting Git shim that asserts zero or one ls-remote calls across multiple lanes and both eligibility passes.
3. `we:scripts/lane-pool.mjs:2742` — Judge `after` whenever it was read, and refuse when neither listing was read. Add a refresh and an acquire test where only the first settings listing fails and the lane has a hiding setting.
4. `we:scripts/lane-pool.mjs:5712` — In lane-pool-borrowers, use the existing 'claimed' barrier to add a stopped operation and an empty ref file after the first look, and expect the lane to be kept. One shared list of checks for both looks would also stop them from drifting apart.
5. `we:scripts/lane-pool.mjs:6364` — Assert the refusal text (`keptReason`: 'a filter or hook setting could not be removed') in the reclaim case, with a setup that reaches the scrub. Card 8776 already notes tighter tests for these two cases, but only as a line to weigh, not as an acceptance item.
6. `we:scripts/lib/lane-salvage.mjs:412` — Add two rows to the existing gone-worktree table for trim and the sweep: a MERGE_AUTOSTASH file, and a ref under refs/worktree in the worktree's git folder.
7. `we:backlog/8776-the-lane-save-carries-the-last-three-rare-folder-layouts-or.md:27` — Turn each point into an acceptance item with a named test. A card lint could flag follow-up text that no acceptance item covers.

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
