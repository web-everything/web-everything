---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:tools/org-database/migrations/0001_organisation_changes.sql", "we:.github/workflows/ci.yml"]
dateOpened: "2026-12-24"
tags: []
---

# Prevention — Extend the named parity test with trailing LF, CR, U+2028 and U+2029, and require invalid IDs to be rejec… (from plateauapp/plateau-app#315 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this PR's latest advisory review named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:tools/org-database/migrations/0001_organisation_changes.sql:38` — Extend the named parity test with trailing LF, CR, U+2028 and U+2029, and require invalid IDs to be rejected before SQL generation. This deterministic regression guard remains a future backlog item.
2. `we:.github/workflows/ci.yml:199` — A check:standards rule that flags workflow comments claiming a fresh or ephemeral machine inside a job whose runs-on reads vars.CI_RUNS_ON.
3. `we:.github/workflows/ci.yml:200` — A check:standards rule that refuses a browser launch (chromium.launch or a @playwright/test import) in files matched by the vitest include list, pointing them to the non-required e2e job.
4. `we:tools/org-database/migrations/0001_organisation_changes.sql:63` — A mutation gate for migrations that removes each CHECK conjunct in turn and requires a named test to fail.

Idempotency key (do not edit): approval-prevention-key:plateauapp/plateau-app#315@14b942974f53a731fc288332dd34429ee41d0532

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
