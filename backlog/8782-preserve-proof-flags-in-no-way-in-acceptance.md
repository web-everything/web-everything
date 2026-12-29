---
bornAs: xp8106p
kind: story
size: 3
status: open
scope: ["we:scripts/operations/review-pr.mjs", "we:scripts/operations/__tests__/review-no-way-in.test.mjs"]
dateOpened: "2026-12-26"
tags: []
---

# Preserve proof flags in no-way-in acceptance publication

Filed from PR #8106's 2026-12-26 codex-correctness advisory at `we:scripts/operations/review-pr.mjs:2403`: acceptance publication discards the proof flags that prevent a no-way-in exemption. The review explicitly assigned this later-round advisory to a card rather than a source repair in that PR.

PR #8106 now implements this behavior and covers both acceptance items in `we:scripts/operations/__tests__/review-no-way-in.test.mjs`, "acceptance publications retain the pass for every proof flag: %s". These are existing regression cases to retain; do not rebuild the completed publication repair.

## Acceptance

- [A1] **Executable** — acceptance publications preserve `trustedAcceptHead`, `operatorClearedHead` and `carriedFrom` when consulting the shared no-way-in policy. `we:scripts/operations/__tests__/review-no-way-in.test.mjs`, "acceptance publications retain the pass for every proof flag: %s", drives each flag through acceptance and verifies every publication retains the red-team obligation.
- [A2] **Executable** — `we:scripts/operations/__tests__/review-no-way-in.test.mjs`, "acceptance publications retain the pass for every proof flag: %s", covers "no proof flags" remaining eligible for the exemption and "earlier break without proof flags" retaining the obligation independently of the flags.

## Non-goals

- [N1] No change to the path classifier, operator ruling, or the meaning of the three proof flags.

## Edge cases

Check all acceptance publication branches and resumed review state. Missing review evidence remains fail-closed. The tests use local injected IO; no network, real publication or mutable shared store is required.

## Left (2026-12-27)

- [A3] The ordinary review run has no proof flags when it publishes an acceptance: the red-team job and dead-owner recovery add them to the stored review afterwards. So a real acceptance cannot pass them on yet; only the "pending" notice is concerned, the job itself asks the policy with the flags.
