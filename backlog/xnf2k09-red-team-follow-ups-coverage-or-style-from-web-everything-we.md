---
kind: story
size: 2
status: open
scope: ["we:conformance-vectors/__tests__/record-table.fixture.ts"]
dateOpened: "2026-12-31"
tags: []
---

# Red-team follow-ups [coverage-or-style] from web-everything/web-everything#8236 (head ffa9b46f3)

Filed mechanically by the red-team gate: the post-accept red team on web-everything/web-everything#8236 (reviewed head `ffa9b46f31c0e54afe22c24d361d3c1d78a0fde5`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:conformance-vectors/__tests__/record-table.fixture.ts:309` — (edge-case, degraded) Table read snapshots ignore intervening set steps.
   - Scenario: Append a read of elementsIn after the set in element/a-link-element-goes-when-its-link-is-refused-later. Both readings report [\[0,"review","l"],[1,"review","m"]\], although the final state contains only [\[1,"review","m"]\]. The contract says read captures the state now; the implementation instead supplies the initial snapshot for every read.
   - Class: coverage-or-style (basis: Reproduced the new aggregation function in Node with runElements supplying the case's documented initial and final states. The existing vector reads only before set, so it misses this error. This affects the test model; no deployed runtime failure was established.)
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
