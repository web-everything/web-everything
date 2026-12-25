---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/ci/workflow-contract.mjs", "we:.github/workflows/stage-pr-view.yml", "we:scripts/ci/__tests__/workflow-contract.test.mjs"]
dateOpened: "2026-12-25"
tags: []
---

# Prevention — In we:scripts/ci/workflow-contract.mjs, compare all steps of unit, ssr and layout with a fingerprint, as… (from frontier-ui/frontierui#217 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this PR's latest advisory review named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/ci/workflow-contract.mjs:171` — In we:scripts/ci/workflow-contract.mjs, compare all steps of unit, ssr and layout with a fingerprint, as the write workflows already do. At least refuse GITHUB_ENV and GITHUB_PATH in any run, and require each conformance harness step without a condition. Add a named test for each.
2. `we:scripts/ci/workflow-contract.mjs:238` — Run the same ACTIONS check over every step in writerProblems, and add a case 'refuses an action at a tag' to the write-workflow tests that looks at the rules apart from the fingerprint.
3. `we:.github/workflows/stage-pr-view.yml:97` — When a PR gets a new commit, compare the files its description calls 'Not changed' with the net changed files, and flag any overlap.

Idempotency key (do not edit): approval-prevention-key:frontier-ui/frontierui#217@dedf9861ab44f604ad79953e471b1f97b2331c13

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
