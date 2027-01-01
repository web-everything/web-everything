---
kind: story
size: 2
status: open
scope: ["we:conformance-vectors/contexts-harness-contract.md"]
dateOpened: "2027-01-01"
tags: []
---

# Red-team follow-ups [correctness-in-normal-use] from web-everything/web-everything#8307 (head 76843334c)

Filed mechanically by the red-team gate: the post-accept red team on web-everything/web-everything#8307 (reviewed head `76843334cb606f7ae895cf4108452cda22155b67`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:conformance-vectors/contexts-harness-contract.md:43` — (failing-input, degraded) The counter boundary excludes the warning required by the CX-7 case
   - Scenario: Run contexts/cx-7/a-missing-member-is-told-once with counters starting after render, as documented. Rendering emits the single missing-title warning; the subsequent assignment correctly emits no duplicate. The harness therefore reports told.times as 0, while the vector expects 1, incorrectly reporting an unmet SHOULD. The diagnostic counter must include the initial-render warning, with that exception documented.
   - Class: correctness-in-normal-use (basis: A read-only probe using the fixture's actual tell function emitted one warning during initial rendering and none after the assignment. Applying the documented counter boundary produced 0 against the shipped expectation of 1.)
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
