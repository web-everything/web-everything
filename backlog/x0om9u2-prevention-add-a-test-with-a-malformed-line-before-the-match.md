---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/operations/open-pr-io.mjs", "we:scripts/lib/pr-size-admission.mjs", "we:scripts/operations/__tests__/open-pr-io.test.mjs", "we:scripts/lib/__tests__/pr-size-admission.test.mjs"]
dateOpened: "2026-12-15"
tags: []
---

# Prevention — Add a test with a malformed line before the matching green record that asserts the exemption stil… (from web-everything/web-everything#7872 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/operations/open-pr-io.mjs:149` — Add a test with a malformed line before the matching green record that asserts the exemption still applies, and refuse only when a malformed line follows the latest matching record. File as a backlog item.
2. `we:scripts/operations/open-pr-io.mjs:145` — Add a `lane/a..b@<sha>` case to the malformed-declaration table and a direct checkSiblingBase case; a diff-scoped mutation gate would catch this class. File as a backlog item.
3. `we:scripts/lib/pr-size-admission.mjs:102` — Add a checker-level case in we:pr-size-admission.test.mjs or the 'declared continuation parents' block: call checkSiblingBase directly with continues {lane:'lane/7357', sha: P.toUpperCase()} and with {lane:'lane/../7357', sha:P}, and assert the undeclared refusal. More generally, a review lens: when a guard is duplicated across layers, each layer needs its own direct test.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#7872@e1166dcf5f9b50f40cb56b1d0da6388db574d3f5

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
