---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/merge-ai-prs.mjs", "we:scripts/lib/gh-metered-reads.mjs", "we:scripts/check-standards-rules.mjs", "we:scripts/__tests__/merge-ai-prs.test.mjs", "we:scripts/lib/__tests__/gh-metered-reads.test.mjs", "we:scripts/__tests__/check-standards-rules.test.mjs"]
dateOpened: "2026-11-28"
tags: []
---

# Prevention — File a card: add a budget regression test in we:merge-ai-prs-commits-paging.test.mjs that moves b… (from web-everything/web-everything#7626 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/merge-ai-prs.mjs:4767` — File a card: add a budget regression test in we:merge-ai-prs-commits-paging.test.mjs that moves `baseRefOid` between two passes at the same head and asserts the expected GraphQL read count, plus a residual entry for stale-snapshot base mismatch. Alternatively key the cache on head plus base ref name and keep the oid check only on the read.
2. `we:scripts/lib/gh-metered-reads.mjs:59` — Add a check:standards or unit gate asserting that every reason string passed to `degraded(...)` in we:scripts/lib/gh-metered-reads.mjs appears as the expected reason in at least one test. That is decidable by script: extract the literals and grep them in `__tests__`.
3. `we:scripts/check-standards-rules.mjs:38` — Extend scanCappedCommitViews to resolve an identifier used as a `--json` value back to its const string initializer in the same file, and to flag array `.join` or concatenation expressions that contain a `commits` element. Add test cases for the const, join and concatenation forms in we:check-standards-capped-commits.test.mjs.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#7626@e739d70b6847bfdaadcd621c8f93204f5430cd5d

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
