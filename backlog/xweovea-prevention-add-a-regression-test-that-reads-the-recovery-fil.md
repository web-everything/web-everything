---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/operations/land-prevention-card.mjs", "we:scripts/lib/card-queue-check.mjs", "we:scripts/operations/__tests__/land-prevention-card.test.mjs", "we:scripts/lib/__tests__/card-queue-check.test.mjs"]
dateOpened: "2027-01-02"
tags: []
---

# Prevention — Add a regression test that reads the recovery file inside the batch callback and asserts Buffer e… (from web-everything/web-everything#8392 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/operations/land-prevention-card.mjs:424` — Add a regression test that reads the recovery file inside the batch callback and asserts Buffer equality with the original validated input.
2. `we:scripts/operations/land-prevention-card.mjs:901` — A check:standards rule for we:scripts/operations/land-prevention-card.mjs: a write() template may not insert a path-valued expression (rel, cardPath, removed, other, name) unless it passes through shownPath.
3. `we:scripts/lib/card-queue-check.mjs:72` — Add percent-decoding and removal of \p{Cf} characters to decodedFinding in we:forge-exec-manifest.mjs, with a table test of the encoded forms.
4. `we:scripts/operations/land-prevention-card.mjs:379` — The same check:standards rule on raw path values in write() templates. It would cover every call site without a test for each.
5. `we:scripts/lib/card-queue-check.mjs:70` — A direct unit table for shownPath that includes a string with U+FFFD.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8392@66d7b004c1a603ccff4517c31e0c184a3c708bcd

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
