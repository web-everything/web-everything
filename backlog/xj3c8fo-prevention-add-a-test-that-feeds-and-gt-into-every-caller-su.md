---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/conveyor/standing-ruling-mark.mjs", "we:scripts/conveyor/__tests__/exit-continue-ledger.test.mjs", "we:scripts/operations/judge-sweep-exit-rulings.mjs", "we:scripts/conveyor/__tests__/standing-ruling-mark.test.mjs", "we:scripts/operations/__tests__/judge-sweep-exit-rulings.test.mjs"]
dateOpened: "2026-12-05"
tags: []
---

# Prevention — Add a test that feeds , and --&gt; into every caller-supplied field of the builder and asserts th… (from web-everything/web-everything#7791 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/conveyor/standing-ruling-mark.mjs:28` — Add a test that feeds `<`, `>` and `--&gt;` into every caller-supplied field of the builder and asserts the output has exactly one record. A cheaper stopgap is a check:standards rule requiring each `.replace(/</g` sanitiser to have a test that mutates it.
2. `we:scripts/conveyor/standing-ruling-mark.mjs:217` — Add one firstGrantable-null case per part of the grantable rule, for example `it.each(['CONTINUE repo=<WE>', 'CONTINUE head=<39hex> repo=<WE>'])('headless CONTINUE is never firstGrantable')`. More generally, the review lens for security-boundary preps should require each part of an AND-ed eligibility rule to have its own negative test, checked by deleting that part.
3. `we:scripts/conveyor/__tests__/exit-continue-ledger.test.mjs:1` — Add a write gate on PR creation in codex-build.sh: when the prep's Acceptance says 'pasted into the PR body', refuse to open the PR unless the body has a fenced output block for each Acceptance command (or each command string appears in the body).
4. `we:scripts/operations/judge-sweep-exit-rulings.mjs:27` — Parameterize the exact-text test with empty and nonempty strings and retain it in the automated test gate.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#7791@d15ca8e6808a6679b23d8054d6416f210eb7571d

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
