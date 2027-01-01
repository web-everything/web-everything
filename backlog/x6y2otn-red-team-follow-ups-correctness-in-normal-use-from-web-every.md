---
kind: story
size: 2
status: open
scope: ["we:scripts/lib/jury-core.mjs"]
dateOpened: "2027-01-01"
tags: []
---

# Red-team follow-ups [correctness-in-normal-use] from web-everything/web-everything#8300 (head 996fb0208)

Filed mechanically by the red-team gate: the post-accept red team on web-everything/web-everything#8300 (reviewed head `996fb0208121f6c0bfcc4463aeac12867f70a75a`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:scripts/lib/jury-core.mjs:2664` — (edge-case, degraded) The explicit test-rule blocker still overrides the later-round carve-out.
   - Scenario: During a delta re-review, discover a narrowed assertion outside the repair that was not previously reported and causes no security or irreversible harm. The new test instruction requires disposition='blocker', while the delta instruction requires parallelizable=true. With introduced=true, worseThanBase=true, impactIfUnfixed='broken', and preventionCaptured=true, normalizeFinding preserves the explicit blocker and deriveVerdict returns 'changes'. This opens another round where the stated later-round rule requires a carve-out. The live buildReviewJudgeRequest also omits round, so the new round-d
   - Class: correctness-in-normal-use (basis: The conflicting instructions and reducer path are directly inspectable: normalizeFinding explicitly preserves a declared blocker regardless of the three answers, and deriveVerdict treats it as outstanding. Runtime verification was blocked by missing dependencies; no reviewer-model behavior was observed.)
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
