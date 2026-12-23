---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/conveyor/review-referral-hold.mjs", "we:scripts/conveyor/__tests__/review-referral-hold.test.mjs"]
dateOpened: "2026-12-22"
tags: []
---

# Prevention — Require each Acceptance line in a prep or card to name a test that fails against the base source,… (from web-everything/web-everything#7922 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/conveyor/review-referral-hold.mjs:75` — Require each Acceptance line in a prep or card to name a test that fails against the base source, and have a check run those named tests on base. A line saying 'can resume' would then need a test that could not resume before.
2. `we:scripts/conveyor/__tests__/review-referral-hold.test.mjs:74` — Add a gate that requires each Acceptance guarantee in the PR body to name a repository-qualified test file and test case, and fails when the body only links to a prep file that is not in the repository.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#7922@211605640078159f850190dfdd604a8d5e3a4540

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
