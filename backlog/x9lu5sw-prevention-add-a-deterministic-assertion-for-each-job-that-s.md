---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/__tests__/ci-workflow.test.ts"]
dateOpened: "2026-12-25"
tags: []
---

# Prevention — Add a deterministic assertion for each job that swaps two distinct command steps and expects the command-… (from frontier-ui/frontierui#219 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this PR's latest advisory review named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/__tests__/ci-workflow.test.ts:256` — Add a deterministic assertion for each job that swaps two distinct command steps and expects the command-contract error; verify it fails when validation ignores order.
2. `we:scripts/__tests__/ci-workflow.test.ts:256` — Add a swap case to the '%s runs exactly the listed commands' test. For the class: a mutation check over we:scripts/ci/workflow-contract.mjs that weakens each compared property separately (content, count, order, keys, folder) and requires a named test to fail for each.
3. `we:scripts/__tests__/ci-workflow.test.ts` — Add a deterministic regression test that swaps two distinct commands in each job and requires rejection; verify it fails when comparison becomes order-insensitive.

Idempotency key (do not edit): approval-prevention-key:frontier-ui/frontierui#219@5cd450bd23625a792e339b2f530adafe0f2f9945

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
