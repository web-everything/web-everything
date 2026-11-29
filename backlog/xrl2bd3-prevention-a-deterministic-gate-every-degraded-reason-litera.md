---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/lib/gh-metered-reads.mjs", "we:scripts/check-standards-rules.mjs", "we:scripts/lib/__tests__/gh-metered-reads.test.mjs", "we:scripts/__tests__/check-standards-rules.test.mjs"]
dateOpened: "2026-11-28"
tags: []
---

# Prevention — A deterministic gate: every degraded('reason') literal in we:scripts/lib/gh-metered-reads.mjs mus… (from web-everything/web-everything#7626 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/lib/gh-metered-reads.mjs:58` — A deterministic gate: every `degraded('<reason>')` literal in we:scripts/lib/gh-metered-reads.mjs must appear as an expected reason in we:merge-ai-prs-commits-paging.test.mjs's malformed table. A small check:standards rule can compare the two sets of string literals.
2. `we:scripts/check-standards-rules.mjs:38` — Make the rule fail closed: in we:scripts/merge-ai-prs.mjs, any `--json` whose next element is not a string literal is a finding unless it is on an explicit allowlist (e.g. the nudge's `fields.join(',')`). Also add an identifier-indirection case to we:check-standards-capped-commits.test.mjs.
3. `we:scripts/lib/gh-metered-reads.mjs:58` — Add a test that collects every `degraded('<reason>')` string in we:scripts/lib/gh-metered-reads.mjs and asserts that each one appears in the `malformed` table or the subprocess-failure table in we:merge-ai-prs-commits-paging.test.mjs.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#7626@b072b5573141f6dd1eac544cc9a3986133156ff6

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
