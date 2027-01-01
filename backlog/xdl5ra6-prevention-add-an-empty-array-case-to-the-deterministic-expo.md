---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/ci/check-packed-package.mjs", "we:.github/workflows/publish-contracts.yml", "we:scripts/ci/__tests__/check-packed-package.test.mjs"]
dateOpened: "2027-01-01"
tags: []
---

# Prevention — Add an empty-array case to the deterministic exports-resolution test matrix, asserting rejection… (from web-everything/web-everything#8352 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this PR's latest advisory review named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/ci/check-packed-package.mjs:220` — Add an empty-array case to the deterministic exports-resolution test matrix, asserting rejection despite a valid later node target.
2. `we:.github/workflows/publish-contracts.yml:358` — Retain a deterministic extraction-limit test that reaches the constrained extraction subshell and asserts the maximum resulting file size.
3. `we:.github/workflows/publish-contracts.yml:358` — Add a test that reaches the net alone, for example by running the step with a `tar` stub whose `-xzOf` prints little while the real extraction writes a file above the limit, or a static assertion that the extraction in this step runs under `ulimit -f 19531`. For the class: a mutation check over the guard lines of publish workflows that fails when removing one reddens no test.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8352@df44fcf56c96f50251f0fa722d58c874ed5f6b94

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
