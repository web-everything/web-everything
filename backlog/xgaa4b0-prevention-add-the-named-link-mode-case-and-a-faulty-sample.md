---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:conformance-vectors/__tests__/pagination.fixture.ts", "we:conformance-vectors/stepper.vectors.ts", "we:conformance-vectors/stepper-harness-contract.md", "we:src/_includes/block-descriptions/stepper.njk", "we:conformance-vectors/breadcrumb.vectors.ts", "we:src/_includes/block-descriptions/record-table.njk", "we:conformance-vectors/__tests__/stepper.vectors.test.mjs", "we:conformance-vectors/__tests__/breadcrumb.vectors.test.mjs"]
dateOpened: "2026-12-30"
tags: []
---

# Prevention — Add the named link-mode case and a faulty sample that follows the current page; require both acti… (from web-everything/web-everything#8207 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:conformance-vectors/__tests__/pagination.fixture.ts` — Add the named link-mode case and a faulty sample that follows the current page; require both activation modes in the conformance matrix.
2. `we:conformance-vectors/stepper.vectors.ts` — Add a deterministic suite check requiring cases for both omitted defaults and every documented explicit enum value, backed by corresponding faulty samples.
3. `we:conformance-vectors/stepper-harness-contract.md` — Extend event observations with cancelability and add the named case plus a cancelable-completion faulty sample to the existing fault-table gate.
4. `we:src/_includes/block-descriptions/stepper.njk` — Require each page-owned behavioral requirement to reference a repository-qualified integration test and observable assertion in a machine-checked coverage manifest.
5. `we:conformance-vectors/breadcrumb.vectors.ts:119` — Add cases: a refused address in `items` set anew, in the `items` attribute and in a folded item that is opened, and a label with markup set anew, each with a faulty sample such as 'checks addresses only at the first drawing'. As a gate: a check over the suites that every rule on addresses or on text-is-text has at least one case whose hostile value arrives in a step after `render`.
6. `we:conformance-vectors/breadcrumb.vectors.ts:119` — Add a `data:` case and one with an invented scheme, plus the faulty sample 'refuses only the schemes it knows as bad'. As a gate: require each suite whose rules cite RV-6 to hold a refused address with an unregistered scheme, ideally from one shared list of hostile addresses.
7. `we:src/_includes/block-descriptions/record-table.njk:32` — Add the login case to the record-table suite, or list it there as not graded. As a gate: when the text of a numbered rule changes, a check requires a change in the suite or harness contract that owns the rule.
8. `we:src/_includes/block-descriptions/stepper.njk:44` — Add one sentence: a page MUST NOT keep passwords, card numbers or other secrets for this, and shows the step that holds them empty, so the reader comes back no further than that step. A review-lens item fits the class: any rule that tells a page to keep typed input must name what is left out.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8207@52a5e19592f8693795ffce8e3197dc9b92dda840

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
