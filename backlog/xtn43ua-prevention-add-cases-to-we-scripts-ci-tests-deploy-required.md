---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:.github/workflows/deploy.yml", "we:scripts/ci/__tests__/deploy-required-checks.test.mjs"]
dateOpened: "2026-12-22"
tags: []
---

# Prevention — Add cases to we:scripts/ci/__tests__/deploy-required-checks.test.mjs that run the whole step scri… (from web-everything/web-everything#7909 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:.github/workflows/deploy.yml:161` — Add cases to we:scripts/ci/__tests__/deploy-required-checks.test.mjs that run the whole step script with a stub `gh` on PATH and assert the exit status and warning for refuse, break-glass and pass.
2. `we:scripts/ci/__tests__/deploy-required-checks.test.mjs` — Have the PR-opening step paste the red and green test output into the body and check the changed files against the prep's Scope list.
3. `we:scripts/ci/__tests__/deploy-required-checks.test.mjs:39` — Add table cases for a light suite marked only by `spec-tests (12)` (refused) and for a near-miss name such as `spec-tests (1) extra` on a full green suite (accepted). The planned S5 interlock test could also derive marker names from the real job matrix.
4. `we:.github/workflows/deploy.yml:158` — Add a test that runs the whole extracted `run:` script under bash with a stub `gh` on PATH. Cover on_main true/false, checks green/red and BREAK_GLASS true/false/unset, asserting exit status and the `::warning::` or `::error::` line.
5. `we:scripts/ci/__tests__/deploy-required-checks.test.mjs:36` — Have the codex-build PR-body step insert the captured baseline-red and final-green vitest output, and fail PR creation when the prep's Acceptance asks for it and it is absent.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#7909@09aa69689248f669230dc97018cba8d3689e8fc2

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
