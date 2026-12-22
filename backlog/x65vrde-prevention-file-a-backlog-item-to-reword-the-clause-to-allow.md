---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/lib/no-prompt-command-rules.mjs", "we:scripts/lib/__tests__/no-prompt-command-rules.test.mjs"]
dateOpened: "2026-12-22"
tags: []
---

# Prevention — File a backlog item to reword the clause to allow explicitly named directories (the current check… (from web-everything/web-everything#7921 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/lib/no-prompt-command-rules.mjs:17` — File a backlog item to reword the clause to allow explicitly named directories (the current checkout, a named sibling checkout, the session's scratch or input directory). Scope wording is not script-decidable, so the cheapest guard is a review check that any new restrictive command rule is compared against the paths the dispatch briefs hand to each opted-in session kind.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#7921@9ebbeb78656c447e10abaecfd9ecc061ebea7918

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
