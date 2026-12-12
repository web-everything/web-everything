---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/operations/codex-audit.mjs", "we:scripts/operations/__tests__/codex-audit.test.mjs"]
dateOpened: "2026-12-12"
tags: []
---

# Prevention — Add a D6b row that accepts a closure for a dotted step id, and add . to the id class. More genera… (from web-everything/web-everything#7830 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/operations/codex-audit.mjs:119` — Add a D6b row that accepts a closure for a dotted step id, and add `.` to the id class. More generally, build identifier fixtures from real backlog ids.
2. `we:scripts/operations/codex-audit.mjs:161` — Require whitespace before `INTENDED`, reject a preceding `not`, and add `UNINTENDED` and `NOT INTENDED` rows to D5-helper. The general rule is that any accept-token parser gets negated-token rows.
3. `we:scripts/operations/codex-audit.mjs:123` — Add a D6b row with the conflicting closure first and the matching one last (`closed.replace(hash, zero) + closed`). Run a delete-the-line mutant for each refusal, not only for those listed in the prep.
4. `we:scripts/operations/codex-audit.mjs:187` — Add a D6 row with two `## Scope` headings that expects 'ambiguous design section'.
5. `we:scripts/operations/__tests__/codex-audit.test.mjs` — Have the PR-body generator or open gate require an evidence section for each Acceptance item that asks for pasted output.
6. `we:scripts/operations/codex-audit.mjs:66` — Add a deterministic test using a nonregular fstatSync result and a readSync spy, asserting refusal, zero reads, and one close.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#7830@f4ce756b57a21330f436e52613c2ef37f7c1c8a9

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
