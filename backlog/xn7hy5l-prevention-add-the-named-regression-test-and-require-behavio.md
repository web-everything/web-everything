---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:conformance-vectors/query-refresh-harness-contract.md", "we:conformance-vectors/__tests__/query-refresh.fixture.ts"]
dateOpened: "2026-12-25"
tags: []
---

# Prevention — Add the named regression test and require behavioral contract guarantees to reference test identi… (from web-everything/web-everything#8014 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:conformance-vectors/query-refresh-harness-contract.md:68` — Add the named regression test and require behavioral contract guarantees to reference test identifiers validated by a deterministic coverage-mapping check.
2. `we:conformance-vectors/__tests__/query-refresh.fixture.ts:156` — Add an assertion with an inline vector that adds rows after a late refresh by hand is sent and checks firstRowInView or rowsMatchFilter. For the class, add a mutation check over the conformance fixtures that fails when a changed fixture line can be altered without any test going red.
3. `we:conformance-vectors/query-refresh-harness-contract.md:68` — Add the named test with assertions that waiting continues while the read is unsent and unanswered; require contract guarantees to reference named tests through a checked coverage manifest.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8014@67393991e7dab9aa1d9016ba445ead569b818f09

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
