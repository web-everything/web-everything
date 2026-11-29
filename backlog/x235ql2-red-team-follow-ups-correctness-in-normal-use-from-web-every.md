---
kind: story
size: 2
status: open
scope: ["we:scripts/operations/review-extra-seats.mjs"]
dateOpened: "2026-11-29"
tags: []
---

# Red-team follow-ups [correctness-in-normal-use] from web-everything/web-everything#7671 (head 1e06174fd)

Filed mechanically by the red-team gate: the post-accept red team on web-everything/web-everything#7671 (reviewed head `1e06174fd8bd3b7592c16548124b0af3e5710cbb`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:scripts/operations/review-extra-seats.mjs:1588` — (failing-input, degraded) Sonnet-overridden security reviews are incorrectly recorded as Opus misses
   - Scenario: Run a review with the supported --model=sonnet override, accept it, then confirm a security finding through the red team. createDefaultJudge preserves the override, so Sonnet performed the security review, but buildMissRows now records its accepting-review miss under model 'opus'. Previously this sequence correctly recorded Sonnet. Miss attribution should use the actual accepting model.
   - Class: correctness-in-normal-use (basis: The new tests explicitly preserve the Sonnet override, and we:cli-adapter.mjs merges it before spawning. The changed miss-row expression unconditionally selects Opus for security and receives no accepting-model metadata. This is a deterministic source-level mismatch; runtime probing was blocked by missing dependencies.)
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
