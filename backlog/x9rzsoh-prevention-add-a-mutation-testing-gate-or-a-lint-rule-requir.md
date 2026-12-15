---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/lib/testing-notes-manifest.mjs", "we:scripts/__tests__/testing-notes-manifest.test.mjs", "we:scripts/lib/__tests__/testing-notes-manifest.test.mjs"]
dateOpened: "2026-12-15"
tags: []
---

# Prevention — Add a mutation-testing gate, or a lint rule requiring each guard clause in a spec-commented funct… (from web-everything/web-everything#7864 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/lib/testing-notes-manifest.mjs:52` — Add a mutation-testing gate, or a lint rule requiring each guard clause in a spec-commented function to be paired with a named test, run over scripts/lib/*.mjs. The cheapest option is a one-line follow-up test for this clause.
2. `we:scripts/lib/testing-notes-manifest.mjs:54` — Add an F-case with a two-character backtick run and a two-character tilde run at line start, each expecting '## Two' to remain a boundary. For the class, add a boundary-mutation gate on changed lines that shifts each numeric comparison by one and fails if no test reddens.
3. `we:scripts/lib/testing-notes-manifest.mjs:44` — Add a control fixture with a BOM-prefixed backtick run after line 1, expecting '## Two' to remain a boundary. The same changed-line mutation gate, dropping each conjunct of a compound condition, would catch the class.
4. `we:scripts/__tests__/testing-notes-manifest.test.mjs:152` — Add a parameterized regression test for one- and two-character runs of both marker characters, asserting that following headings remain separate fragments.
5. `we:scripts/__tests__/testing-notes-manifest.test.mjs:152` — Add the named boundary test and a deterministic mutation check that lowering the minimum opening length makes it fail.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#7864@6b2371c1e0b7ba8d7dba2c8e7263c48a90a43a64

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
