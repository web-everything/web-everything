---
kind: story
size: 2
status: open
scope: ["we:scripts/lane-pool.mjs"]
dateOpened: "2026-12-30"
tags: []
---

# Red-team follow-ups [correctness-in-normal-use] from web-everything/web-everything#8170 (head cc5228931)

Filed mechanically by the red-team gate: the post-accept red team on web-everything/web-everything#8170 (reviewed head `cc52289310cecb2c38b56a75596bc23d058f5bfd`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:scripts/lane-pool.mjs:809` — (edge-case, degraded) Sibling origin repair resolves relative remote paths against the caller’s directory.
   - Scenario: Have /work/frontierui configured with origin ../remotes/frontierui.git and an existing pool sibling correctly pointing to /work/remotes/frontierui.git. From /work/web-everything/scripts, run we:scripts/lane-pool.mjs refresh --reference=/work/web-everything --no-install. ensureOneSibling passes the primary’s relative URL unchanged into origin repair, which replaces the correct sibling URL with /work/web-everything/remotes/frontierui.git. Fetch then fails and the sibling remains stale. Resolve the configured URL relative to the primary sibling checkout before comparison and repair.
   - Class: correctness-in-normal-use (basis: A read-only probe of originDrift and poolAddress confirmed that a correct absolute sibling URL is classified as drift and replaced with a path based on process.cwd(). The production refresh path passes the primary sibling’s raw remote URL into these helpers. The full mutating refresh was not run.)
   - Claude's re-check: demonstrated break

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
