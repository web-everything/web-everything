---
kind: story
size: 2
status: open
scope: ["we:scripts/lane-pool.mjs"]
dateOpened: "2026-12-15"
tags: []
---

# Red-team follow-ups [live-reproduced, correctness-in-normal-use] from web-everything/web-everything#7823 (head b0700b42e)

Filed mechanically by the red-team gate: the post-accept red team on web-everything/web-everything#7823 (reviewed head `b0700b42ebedb753d7d2875b3365181cc45a8aec`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:scripts/lane-pool.mjs:1617` — (edge-case, degraded) Relative origin aliases can undergo an unintended second rewrite
   - Scenario: From /work/caller/lane-3, use --origin=mirror/web-everything.git with operator mappings url."../../origin/".insteadOf=mirror/ and url."/missing/".insteadOf=/work/origin/. Let /work/origin/web-everything.git be a valid origin. Direct Git access applies the first mapping once and succeeds. The new code expands the alias, resolves it to /work/origin/web-everything.git, then passes that absolute path back to Git, triggering the second mapping to /missing/web-everything.git. Growth and explicit-branch probes therefore refuse a reachable origin; cloneLane uses the same transformation. The relative a
   - Class: live-reproduced (basis: A read-only real-Git probe against the existing checkout succeeded with the original alias and failed with exit 128 after the absolute-path transformation. Both extracted production probe functions returned ok:false with these mappings. Mappings were supplied through Git -c; temporary-directory creation and cleanup were stubbed to avoid filesystem writes.)
   - Also class: correctness-in-normal-use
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
