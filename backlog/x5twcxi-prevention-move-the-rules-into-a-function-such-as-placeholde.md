---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/__tests__/deploy-security.test.mjs"]
dateOpened: "2026-12-26"
tags: []
---

# Prevention — Move the rules into a function such as placeholdersIn(entry) and add an it.each of made-up bad en… (from web-everything/web-everything#8107 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/__tests__/deploy-security.test.mjs:1107` — Move the rules into a function such as `placeholdersIn(entry)` and add an `it.each` of made-up bad entries (`job 2`, `step 3`, right `?`, event `?`, filter `?`) that must be refused. As a gate: a check that a guard over a live table in this file also has at least one refused sample.
2. `we:scripts/__tests__/deploy-security.test.mjs:1107` — Extend the same check to the `secrets` lists of the workflow, jobs and steps and refuse `?` there, with a short named allow-list if a workflow ever needs an unnamed mention.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8107@439a4f1405c4f4aa9a37c87db49ec18e7c6f7724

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
