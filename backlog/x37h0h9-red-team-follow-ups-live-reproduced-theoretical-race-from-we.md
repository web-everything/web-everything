---
kind: story
size: 2
status: open
scope: ["we:scripts/lib/review-red-team-on-skip.mjs"]
dateOpened: "2027-01-01"
tags: []
---

# Red-team follow-ups [live-reproduced, theoretical-race] from web-everything/web-everything#8324 (head 4334e05af)

Filed mechanically by the red-team gate: the post-accept red team on web-everything/web-everything#8324 (reviewed head `4334e05af7cdfbe99a14c0e2a24a0fa7e599f90f`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:scripts/lib/review-red-team-on-skip.mjs:1382` — (edge-case, degraded) Identical policy-carry comments permanently block carried-check recovery
   - Scenario: Provide an unchanged, unedited policy-clear source on head A and two identical trusted policy-carry comments on head B, both naming A, with B's carried check still owed. The source guard rejects the earlier duplicate as 'another result on this head', even though both comments contain the same result. Every recovery attempt repeats that refusal. Identical duplicate policy carries should be accepted, as identical ordinary carry envelopes already are.
   - Class: live-reproduced (basis: An isolated read-only probe executed the current carrySourceHold function with canonical policy-clear parser projections and a valid-source proof. One carry returned null; adding an identical second carry returned the permanent source-hold reason. Publication IO was stubbed; no end-to-end publisher run was completed.)
   - Also class: theoretical-race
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
