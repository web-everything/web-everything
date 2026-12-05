---
kind: story
size: 2
status: open
scope: ["we:scripts/held-cards-io.mjs"]
dateOpened: "2026-12-05"
tags: []
---

# Red-team follow-ups [correctness-in-normal-use] from web-everything/web-everything#7796 (head 2e6afe0d6)

Filed mechanically by the red-team gate: the post-accept red team on web-everything/web-everything#7796 (reviewed head `2e6afe0d63b25c57b53e9a7c3e22f053fec736d7`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:scripts/held-cards-io.mjs:346` — (failing-input, degraded) Successful parked PRs now leave their lanes leased because the PR-number parser rejects the real response shape.
   - Scenario: File one pending card with a passing audit and a successful default open-pr response containing findings.submit.effects[0].result with outcome="opened", pr=4242 and url=null. This is the actual parked-PR response shape. prNumber recognizes only number fields or /pull/ URLs, so pr remains null and filing throws "open-pr returned no PR number". The new cleanup condition then skips release despite the PR having opened, stranding a lane on each successful batch. Read the submission result's pr field, mark the cards, and release the lane.
   - Class: correctness-in-normal-use (basis: The actual classifySubmit export produced the numeric-pr/null-url response in a read-only probe; extractSubmitResult recovered 4242 while an equivalent held-card parser probe returned null. The parser mismatch predates this diff, but the new release condition newly relies on it and introduces the retained-lane regression. No concurrency or attacker is required.)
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
