---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/check-standards.mjs", "we:scripts/__tests__/check-standards.test.mjs"]
dateOpened: "2026-12-14"
tags: []
---

# Prevention — Add two cases to we:check-standards-lookup.test.ts (webeverything written as a regular file, and a stat er… (from frontier-ui/frontierui#61 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/check-standards.mjs:65` — Add two cases to we:check-standards-lookup.test.ts (webeverything written as a regular file, and a stat error such as a symlink loop), each asserting exit 1 and `reason=we-source-unreadable`. As a class gate, require branch coverage on we:scripts/check-standards.mjs's loader.
2. `we:scripts/check-standards.mjs:49` — Add a T8 row with an array-valued weSpecPath asserting exit 1 and `reason=spec-path-malformed`. As a class gate, use branch coverage on the checker.
3. `we:scripts/check-standards.mjs:48` — Add a missing-weSpecPath fixture that runs through the `contract()` helper and give the line a reason code. A single `specErr(reason, message)` helper would make the code mandatory.
4. `we:scripts/check-standards.mjs:98` — Run `npm run check:standards -- --require-we` in we:ci.yml, or add a check:standards rule that fails when the CI workflow calls check-standards without --require-we.

Idempotency key (do not edit): approval-prevention-key:frontier-ui/frontierui#61@7e2da4fe0c9ae49641b02be27c2a9a9ae1819ce1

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
