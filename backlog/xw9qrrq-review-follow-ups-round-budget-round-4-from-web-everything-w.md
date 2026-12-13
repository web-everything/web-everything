---
kind: story
size: 2
status: open
scope: ["we:scripts/operations/__tests__/dispatch-provider-pr-guard.test.mjs"]
dateOpened: "2026-12-13"
tags: []
---

# Review follow-ups (round-budget, round 4) from web-everything/web-everything#7747

Filed mechanically by the unattended review loop: web-everything/web-everything#7747's review (reviewed head `bb6094294efd7df49f065ff54e4dc37d04781f04`) (finding set `42ac87280e916ba4`) was accepted because round 4 is past the round budget K=3 and no finding is broken (card 5471). Each finding below was deferred to this card instead of another fix round:

1. `we:scripts/operations/__tests__/dispatch-provider-pr-guard.test.mjs:231` — correctness, CONFIRMED degraded: Both cases of the new test 'forwards explicit true through the default agent for fix/ci-heal despite the environment refusal' build the sink's default agent and default resolveRoute without stubbing the claude-binary lookup. That lookup scans the real process PATH, so the hermetic guard flags 'fs.ac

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
