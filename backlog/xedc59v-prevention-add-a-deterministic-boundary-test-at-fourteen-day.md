---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/sibling-pin.mjs", "we:scripts/deploy-pin.mjs", "we:.github/workflows/apply-review-request.yml", "we:scripts/__tests__/sibling-pin.test.mjs", "we:scripts/__tests__/deploy-pin.test.mjs"]
dateOpened: "2026-12-25"
tags: []
---

# Prevention — Add a deterministic boundary test at fourteen days plus one second, and compare elapsed time before round… (from plateauapp/plateau-app#326 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this PR's latest advisory review named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/sibling-pin.mjs:27` — Add a deterministic boundary test at fourteen days plus one second, and compare elapsed time before rounding for display.
2. `we:scripts/sibling-pin.mjs:33` — Add deterministic tests that exercise both registered entry points, assert emitted warnings, and inject a workflow-read failure while asserting normal completion.
3. `we:scripts/deploy-pin.mjs:47` — Add a deterministic subprocess test with each pin invalid in turn, asserting a nonzero exit and completely empty stdout.
4. `we:.github/workflows/apply-review-request.yml:55` — In we:deploy-pin.test.mjs, apply the `readsMainPin` logic, generalised over the job name, to we:.github/workflows/apply-review-request.yml's `apply` job, with mutation cases for a missing ref, `github.sha` and a second checkout before the reader.
5. `we:scripts/sibling-pin.mjs:39` — Let `warnAboutSibling` accept an optional workflow URL and add a named test that a missing or malformed we:deploy.yml neither throws nor prints a warning.
6. `we:.github/workflows/apply-review-request.yml:53` — File a card to update the ops/review-requests copy, then add a scheduled or check:standards gate that compares we:.github/workflows/apply-review-request.yml on that branch with main's and fails when they differ.

Idempotency key (do not edit): approval-prevention-key:plateauapp/plateau-app#326@03c55d185b6fecf6d6874647ff7ff57046c2786a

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
