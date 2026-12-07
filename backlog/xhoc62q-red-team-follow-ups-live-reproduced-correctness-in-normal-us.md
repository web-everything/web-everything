---
kind: story
size: 2
status: open
scope: ["we:scripts/lib/lane-pool-recover.mjs"]
dateOpened: "2026-12-06"
tags: []
---

# Red-team follow-ups [live-reproduced, correctness-in-normal-use] from web-everything/web-everything#7801 (head 2333e4bfd)

Filed mechanically by the red-team gate: the post-accept red team on web-everything/web-everything#7801 (reviewed head `2333e4bfdb24369e0b16738768fbecb1157d20aa`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:scripts/lib/lane-pool-recover.mjs:208` — (edge-case, degraded) Repeating the configured operator feed in the environment bypasses scratch-pool suppression
   - Scenario: Configure file.path as a non-default operator feed, such as ~/workspace/.operations/handoff/custom-events.jsonl, and invoke recovery for /tmp/disposable/web-everything. Without an environment override, publication is suppressed. Set WE_NEEDS_YOU_FEED to that same configured feed and publication proceeds: privateFeed compares only against the hard-coded default filename. The unchanged operator feed should remain guarded, preventing scratch-pool alerts from entering it.
   - Class: live-reproduced (basis: Executed the checked-out guard and resolveSettings functions with a recording publisher: settings-only produced zero calls; repeating the same path in the environment produced one call. Functions were extracted for the probe because full module import failed on missing markdown-it. No feed was written.)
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
