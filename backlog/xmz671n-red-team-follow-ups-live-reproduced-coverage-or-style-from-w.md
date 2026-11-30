---
kind: story
size: 2
status: open
scope: ["we:scripts/lib/review-escalation.mjs"]
dateOpened: "2026-11-29"
tags: []
---

# Red-team follow-ups [live-reproduced, coverage-or-style] from web-everything/web-everything#7654 (head d3df19e41)

Filed mechanically by the red-team gate: the post-accept red team on web-everything/web-everything#7654 (reviewed head `d3df19e411ae3ebe479422e751a2b9c55d65bc5a`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:scripts/lib/review-escalation.mjs:2134` — (edge-case, degraded) An abbreviated clearance SHA falsely lapses on the unchanged head
   - Scenario: A trusted operator clearance contains reviewed-sha aaaaaaaaa and cleared-human Nicolas; the unchanged live head is aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa. The existing marker builder explicitly accepts abbreviated SHAs, and acceptanceCoversHead returns covers:true. However, readDrainAcceptance marks this clearance lapsed, and decideDrainReviewGate parks review:human and reports that the clearance is revoked. Resolve the supported abbreviated SHA before comparison so an unchanged cleared commit does not require another human ceremony.
   - Class: live-reproduced (basis: Reproduced through the actual readDrainAcceptance and decideDrainReviewGate functions with injected complete GitHub comment/count responses and carry disabled. Coverage passed while the new lapse check caused a human-required park.)
   - Also class: coverage-or-style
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
