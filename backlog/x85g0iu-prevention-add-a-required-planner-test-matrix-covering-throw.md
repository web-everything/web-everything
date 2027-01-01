---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/lib/review-red-team-on-skip.mjs", "we:scripts/lib/__tests__/review-red-team-on-skip.test.mjs"]
dateOpened: "2027-01-01"
tags: []
---

# Prevention — Add a required planner test matrix covering thrown witness reads and unavailable headRows, assert… (from web-everything/web-everything#8324 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this PR's latest advisory review named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/lib/review-red-team-on-skip.mjs:170` — Add a required planner test matrix covering thrown witness reads and unavailable headRows, asserting refusal before dispatch and retry admission.
2. `we:scripts/lib/__tests__/review-red-team-on-skip.test.mjs:3086` — Add a required interruption matrix that invokes recovery after each publication boundary and asserts completion of missing artifacts, continued holding until completion, and eventual hold release.
3. `(no file cited)` — Export the hold as a named factory, as `carriedCheckPublisher` is, and test it over a fake gh: held after the check, open after the release, and a throw when the status post fails. As a gate: a lint that lists defaults of the form `isUnderTest() ? null : <inline function>` without an exported, tested factory.
4. `(no file cited)` — Give the fixtures `headRows`, let the rule refuse without them, and add the case "unreadable stored rows refuse the ruled rerun before dispatch". As a gate: a lint on an empty catch whose fallback value is then passed to a refusal predicate.
5. `we:scripts/lib/review-red-team-on-skip.mjs:1466` — Scrub secrets once in the daemon's `note` and row-reason writer, with known leak shapes as test cases, instead of leaving text out at single call sites.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8324@492dfda5557f05c5c5f028128eeaeeb3dbf7437b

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
