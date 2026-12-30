---
kind: story
size: 2
status: open
scope: ["we:scripts/operations/land-advance-io.mjs"]
dateOpened: "2026-12-30"
tags: []
---

# Red-team follow-ups [correctness-in-normal-use] from web-everything/web-everything#8198 (head cc38c40ee)

Filed mechanically by the red-team gate: the post-accept red team on web-everything/web-everything#8198 (reviewed head `cc38c40ee93f24b70af8fcf662ef5fb09e745320`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:scripts/operations/land-advance-io.mjs:105` — (edge-case, degraded) One unreadable comment account blocks every land-advance action.
   - Scenario: Two open PRs owe CI repairs. Both PR/comment reads succeed; PR A has a trusted-login comment whose new account lookup returns HTTP 502, while PR B has an empty comment thread. A's lookup throws, and the repair-evidence reader adds it to the global errors array. createLandAdvanceApplier then refuses the entire plan at line 230, including B's repair. The account failure should hold A while allowing B to proceed.
   - Class: correctness-in-normal-use (basis: A read-only probe confirmed that the new withCommentAccounts call propagates HTTP 502. The reader records that exception through get as a global source error, and the applier explicitly rejects any plan containing errors. This requires an ordinary lookup failure, without attacker access or concurrent writes.)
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
