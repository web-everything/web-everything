---
kind: story
size: 2
status: open
scope: ["we:scripts/conveyor/soak/__tests__/fixpresent-lines.test.mjs"]
dateOpened: "2026-12-27"
tags: []
---

# Red-team follow-ups [live-reproduced, correctness-in-normal-use] from web-everything/web-everything#8143 (head 07ffa0fd3)

Filed mechanically by the red-team gate: the post-accept red team on web-everything/web-everything#8143 (reviewed head `07ffa0fd33edff2adfdd1c1c5a661b9b0e51b8da`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:scripts/conveyor/soak/__tests__/fixpresent-lines.test.mjs:124` — (edge-case, degraded) Legacy ancestry checks falsely report missing repair lines in shallow checkouts
   - Scenario: Run the guard on the supplied clean shallow checkout. The existing shadow-short-thread-unknown descriptor checks ancestry of 8bca7188291f1bad5b03cad6578b9958a6c5b251, which is unavailable locally, and returns false. The new wrapper records asked=true for git, so the filter reports a lost repair despite no source reads. This fails the final assertion with unchanged repair sources. Ancestry-only grandfathered checks should be excluded alongside declarative fixCommit checks.
   - Class: live-reproduced (basis: An isolated read-only probe using the actual descriptor and the new subprocess tracking/filter produced present=false, asked=true, reported=true. Git confirmed this checkout is shallow and the historical commit lookup exits 128. The complete test could not run because esbuild is unavailable.)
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
