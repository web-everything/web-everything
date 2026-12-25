---
bornAs: x00uq9s
kind: story
size: 2
status: open
scope: ["we:scripts/conveyor"]
dateOpened: "2026-10-25"
tags: []
---

# Rulesets as product settings

[held entry 254] (session 2026-10-12, held — operator: 'we can wait') Rulesets as product settings. Today ruleset 24883772 (repo) and 24930207 (org) are applied by hand from we:scripts/rulesets/*.json with the operator's gh. Make the desired ruleset state a cascade setting the product applies/reconciles (operator-credential operation, dry-run diff, rollback), so e.g. requiring merge-gate is a setting toggle, not a manual PUT.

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

## Ready to start (2026-12-25)

- Gets: Turning a required check on or off is a setting, with a preview of the change and a way back.
- Files: we:scripts/rulesets/*.json, a new operation under we:scripts/operations/
- Test: Preview shows the difference without writing; a failed read refuses to write. The card's test line is a TODO.
- Waits for: A written acceptance test on the card, and an operator credential for the real write. The preview part can start first.
