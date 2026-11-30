---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/lib/github-app-installations.mjs", "we:scripts/lib/__tests__/github-app-installations.test.mjs"]
dateOpened: "2026-11-29"
tags: []
---

# Prevention — Add a mutation-probe lens to review (or a stryker-style check on guarded early-return lines in we… (from web-everything/web-everything#7677 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this PR's latest advisory review named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/lib/github-app-installations.mjs:124` — Add a mutation-probe lens to review (or a stryker-style check on guarded early-return lines in we:scripts/lib/github-app-installations.mjs) that requires each new refusal branch to have a test case that reaches only that branch.
2. `we:scripts/lib/github-app-installations.mjs:124` — Add an it.each row to the 'abbreviated graphql repo fields refuse' table where the `o`/`r` value agrees with owner/name, e.g. ['-f','owner=frontier-ui','-f','name=frontierui','-f','r=frontierui']. More generally, a mutation-testing lens on guard lines in token-selection code (each refusal branch must have a test that reddens when it is deleted).

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#7677@601cc277447649b6e3bde9f8dddaf099e541983f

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
