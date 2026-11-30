---
kind: story
size: 2
status: open
scope: ["we:scripts/operations/operator-why.mjs"]
dateOpened: "2026-11-30"
tags: []
---

# Red-team follow-ups [correctness-in-normal-use] from web-everything/web-everything#7729 (head dea186042)

Filed mechanically by the red-team gate: the post-accept red team on web-everything/web-everything#7729 (reviewed head `dea18604234a183ba655e5285991e7cb701e52e1`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:scripts/operations/operator-why.mjs:53` — (failing-input, degraded) Delegated pending reviews recommend a rearm operation that cannot run
   - Scenario: Pass explainWhy an OPEN PR with humanHoldDelegated=true, labels review:human and review:pending, no claims, and a review log line 'PR #5017 refused: cap-exhausted'. It recommends 'we:run.mjs rearm --preview'. However, decideSetLabel refuses rearm without review:changes or review:accepted, and planOperatorControl explicitly excludes review:human from its pending-review wake exception. Following the recommendation therefore produces no recovery. A cap refusal should suggest the applicable round grant, or omit the suggestion when no supported recovery is known.
   - Class: correctness-in-normal-use (basis: A direct Node probe reproduced the rearm recommendation. The control's rejection follows from we:scripts/review-set-label.mjs and we:scripts/operations/operator-controls.mjs. This PR newly routes delegated human holds through that suggestion branch.)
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
