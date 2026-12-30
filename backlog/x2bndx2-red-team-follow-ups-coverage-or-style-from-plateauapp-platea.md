---
kind: story
size: 2
status: open
scope: ["we:scripts/lib/real-waits.mjs"]
dateOpened: "2026-12-30"
tags: []
---

# Red-team follow-ups [coverage-or-style] from plateauapp/plateau-app#407 (head 31e3fca48)

Filed mechanically by the red-team gate: the post-accept red team on plateauapp/plateau-app#407 (reviewed head `31e3fca48b6fd7905ada0d82435c2dc7b4d1900e`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:scripts/lib/real-waits.mjs:12` — (edge-case, degraded) Mixed-clock files bypass the new guard against real waits
   - Scenario: Pass pausesIn two tests: one containing vi.useFakeTimers({ toFake: ['setTimeout'] }), and another containing await pause(150). A read-only Node probe returned 0 instead of 1. This already excludes we:live-keep.test.mjs, whose individual fake-timer tests coexist with real pauses and an afterEach that restores real timers. Adding another fixed pause to its real-timer tests therefore leaves realWaits unchanged and the guard green. Real pauses outside fake-timer scopes should remain counted and new ones should fail the guard.
   - Class: coverage-or-style (basis: The counting failure was reproduced with an in-memory input, and the existing mixed-clock file confirms its relevance. This is a test-enforcement gap; no application runtime failure is claimed.)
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
