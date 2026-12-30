---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/operations/fix-run.mjs", "we:scripts/conveyor/fix-procedure.mjs", "we:scripts/operations/__tests__/fix-run.test.mjs", "we:scripts/conveyor/__tests__/fix-procedure.test.mjs"]
dateOpened: "2026-12-29"
tags: []
---

# Prevention — Add a deterministic regression test that fails the expiry notice, replaces the pending record thr… (from web-everything/web-everything#8176 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/operations/fix-run.mjs:1584` — Add a deterministic regression test that fails the expiry notice, replaces the pending record through another repair, then asserts that a later start still posts the original drop notice exactly once.
2. `we:scripts/conveyor/fix-procedure.mjs:959` — Add a test that runs the real fix-begin command with a fake gh on PATH, a temporary HOME and a planted pending record, and expects exit 3 with earlier-repair-paid and then exit 0. As a class guard, a check:standards rule: an injected dependency that defaults to null and is supplied only in the IS_CLI block needs a test that spawns the command.
3. `we:scripts/operations/fix-run.mjs:1695` — The same spawned end-to-end test, with cases for nothing owed (paid null) and new work (newJob true). As a class guard, a check:standards rule that a new command-line flag branch must be named in at least one test that spawns the script.
4. `we:scripts/operations/fix-run.mjs:858` — A table test that writes the record under the slug, the short key and undefined, and expects each to be paid by a pay-only start. As a class guard, make the store normalise its own key so that only one spelling can exist.
5. `we:scripts/operations/fix-run.mjs:1200` — Add a `state: 'MERGED'` row to the existing `reports new work when there is %s` table. As a class guard, a mutation run over changed boolean conditions would report such a surviving operand.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8176@2591def63119d81be9e46271c9a06a078d6b8a04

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
