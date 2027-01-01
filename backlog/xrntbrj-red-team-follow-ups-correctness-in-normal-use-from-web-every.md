---
kind: story
size: 2
status: open
scope: ["we:scripts/pr-land.mjs"]
dateOpened: "2027-01-01"
tags: []
---

# Red-team follow-ups [correctness-in-normal-use] from web-everything/web-everything#8314 (head 46b2509f8)

Filed mechanically by the red-team gate: the post-accept red team on web-everything/web-everything#8314 (reviewed head `46b2509f874e23c40f7a5011e428f82c7e8610b0`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:scripts/pr-land.mjs:1938` — (edge-case, degraded) A cleared size-review hold still suppresses the readiness label
   - Scenario: Run --label-on-green on a 301-line leaf-only PR that receives review:pending during size admission. While pr-land waits for CI, accept the exact head, remove review:pending, and record its reviewed SHA. When CI turns green, final scoring recognizes acceptedAtHead:true, but the earlier scoring call left held permanently true. The new !held guard therefore skips ready-to-merge and the result incorrectly reports held:true. It should recompute held from the final verdict and observed labels, then publish readiness. The standalone drain must otherwise repair the missing label.
   - Class: correctness-in-normal-use (basis: Review completing during the CI wait is an ordinary supported sequence. An in-memory Node probe executed the checked-in scoring closure and publication block with mocked forge, diff, and policy inputs: final acceptance was recognized, but held remained true and readiness writes were zero. Updating held from the latest hold decision produced one readiness write. Full CLI verification was unavailable because checkout dependencies are missing.)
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
