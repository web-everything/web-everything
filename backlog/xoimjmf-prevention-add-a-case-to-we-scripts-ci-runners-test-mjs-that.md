---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:.github/workflows/ci.yml"]
dateOpened: "2027-01-02"
tags: []
---

# Prevention — Add a case to we:scripts/ci-runners.test.mjs that works out the group and the check name for a start with… (from plateauapp/plateau-app#463 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this PR's latest advisory review named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:.github/workflows/ci.yml:61` — Add a case to we:scripts/ci-runners.test.mjs that works out the group and the check name for a start with `daily` on a ref other than main and expects it not to share `ci-daily`; then add `github.ref == 'refs/heads/main'` to the condition or the ref to the group.

Idempotency key (do not edit): approval-prevention-key:plateauapp/plateau-app#463@c0a69966a016a0574f1aefa2d05d33562ea4f2ec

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
