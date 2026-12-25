---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/ci/workflow-contract.mjs", "we:.github/workflows/ci.yml", "we:scripts/ci/__tests__/workflow-contract.test.mjs"]
dateOpened: "2026-12-24"
tags: []
---

# Prevention — In we:scripts/ci/workflow-contract.mjs, require persist-credentials: false on every actions/checkout step… (from frontier-ui/frontierui#194 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this PR's latest advisory review named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/ci/workflow-contract.mjs:5` — In we:scripts/ci/workflow-contract.mjs, require `persist-credentials: false` on every actions/checkout step in movable jobs, set it in we:.github/workflows/ci.yml, and add a named test that removes it.
2. `we:scripts/ci/workflow-contract.mjs:52` — Make the extraction skip single-quoted strings, and add this form to the reference lists in the 'rejects secrets' and 'refuses github.token' tests.
3. `we:.github/workflows/ci.yml:55` — Add a contract rule that every action in movable jobs is pinned to a commit SHA, and document that the runner must be ephemeral or run as an isolated user before CI_RUNS_ON is set.
4. `we:scripts/ci/workflow-contract.mjs:4` — Add a deterministic contract test accounting for checkout’s implicit authentication, and scope the enforced guarantee to the credential behavior actually permitted.

Idempotency key (do not edit): approval-prevention-key:frontier-ui/frontierui#194@5e1f6b978707e584d4540db8f428b31b87191bb0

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
