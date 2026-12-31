---
kind: story
size: 2
status: open
scope: ["we:conformance-vectors/press-area-harness-contract.md"]
dateOpened: "2026-12-30"
tags: []
---

# Red-team follow-ups [correctness-in-normal-use] from web-everything/web-everything#8229 (head 40b214434)

Filed mechanically by the red-team gate: the post-accept red team on web-everything/web-everything#8229 (reviewed head `40b2144348367a31bf53ccb6282e3e7ffa4a9ee2`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:conformance-vectors/press-area-harness-contract.md:177` — (failing-input, degraded) A driver following the return contract fails the absolute-badge case.
   - Scenario: Run a-badge-out-of-the-flow-beside-a-small-link. Its badge has position absolute. The documented placed formatter specifies only relative and in a corner as position suffixes, producing 'New, beside a'. The vector instead requires 'New, beside a, absolute', so readings fails deep equality despite correct press behavior. The contract and expected observation should agree.
   - Class: correctness-in-normal-use (basis: A read-only probe evaluated the actual exported vector and compared its expected placement with the documented formatting rules, confirming the string mismatch. This affects independently implemented drivers without timing or attacker assumptions.)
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
