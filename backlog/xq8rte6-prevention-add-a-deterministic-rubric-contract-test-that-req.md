---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:docs/agent/vision-tiers.md", "we:scripts/__tests__/design-knowledge-distillation.test.mjs"]
dateOpened: "2026-12-25"
tags: []
---

# Prevention — Add a deterministic rubric-contract test that requires the preference-scoring exclusion, and requ… (from web-everything/web-everything#8083 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:docs/agent/vision-tiers.md:160` — Add a deterministic rubric-contract test that requires the preference-scoring exclusion, and require each new rubric guarantee to map to a named assertion.
2. `we:docs/agent/vision-tiers.md:160` — Add a named case to we:scripts/__tests__/design-knowledge-distillation.test.mjs that asserts the rubric states that preferences get no score. For the class: a check:standards rule that lists the rubric's normative sentences and requires each to be pinned by a test.
3. `we:scripts/__tests__/design-knowledge-distillation.test.mjs:51` — Extend the axis 1 case to assert that the row contains 1.4.3 and 1.4.11 and that the axis 1 paragraph contains 1.4.1.
4. `we:docs/agent/vision-tiers.md:161` — Add a named regression test asserting equal quality scores for otherwise equivalent examples differing only in these preferences.
5. `we:docs/agent/vision-tiers.md:160` — Require every new rubric scoring guarantee to map to a named behavioral test, with a deterministic check that each mapping resolves to an existing test.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8083@74275a3f93dee2ce16dc177456c4ebe7b78335f9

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
