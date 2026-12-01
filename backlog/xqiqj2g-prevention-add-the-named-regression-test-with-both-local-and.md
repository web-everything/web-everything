---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/lib/pr-size-admission.mjs", "we:scripts/lib/__tests__/pr-size-admission.test.mjs"]
dateOpened: "2026-11-30"
tags: []
---

# Prevention — Add the named regression test with both local and remote child refs to the required sibling-base… (from web-everything/web-everything#7526 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this PR's latest advisory review named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/lib/pr-size-admission.mjs:172` — Add the named regression test with both local and remote child refs to the required sibling-base test suite.
2. `we:scripts/lib/pr-size-admission.mjs:183` — Add the named regression test to the required sibling-base suite, asserting admission after merging the squash-containing main into the submitted branch.
3. `we:scripts/lib/pr-size-admission.mjs:208` — Add the named regression test to the required sibling-base suite, asserting admission when one squash contains both parent and child work.
4. `we:scripts/lib/pr-size-admission.mjs` — Add the named regression test to the required test gate, combining squash landing with sibling advancement through the submitted head and asserting that publication succeeds.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#7526@65bc0560aae98af66a8488b2f9ec2a2548a75616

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
