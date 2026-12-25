---
kind: story
size: 2
status: open
scope: ["we:src/_includes/block-descriptions/router.njk"]
dateOpened: "2026-12-25"
tags: []
---

# Red-team follow-ups [correctness-in-normal-use, coverage-or-style] from web-everything/web-everything#8024 (head 6f67a1bff)

Filed mechanically by the red-team gate: the post-accept red team on web-everything/web-everything#8024 (reviewed head `6f67a1bff3157eb3b21dbe764a0185a3600bc747`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:src/_includes/block-descriptions/router.njk:233` — (edge-case, degraded) The documented redirect counter omits leave-guard redirects, exceeding the promised 20-hop limit.
   - Scenario: Start on /editor with a leave guard returning /r1. Give /r1 through /r21 entry guards returning the next numbered address. The leave redirect does not increment redirects, so the example reaches /r21 before rejecting /r22: 21 consecutive redirects without showing content. The stated maximum requires rejecting /r21 after 20 redirects.
   - Class: correctness-in-normal-use (basis: A read-only Node harness reproducing the documented leave and entry branches observed 21 forward redirects. This establishes an inconsistency in the published example; the unavailable Frontier UI runtime was not tested.)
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
