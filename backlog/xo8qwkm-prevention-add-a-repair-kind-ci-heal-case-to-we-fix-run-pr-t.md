---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/operations/fix-run.mjs", "we:scripts/lib/review-precedents-io.mjs", "we:scripts/operations/__tests__/fix-run.test.mjs", "we:scripts/lib/__tests__/review-precedents-io.test.mjs"]
dateOpened: "2026-12-29"
tags: []
---

# Prevention — Add a --repair-kind=ci-heal case to we:fix-run-pr-text.test.mjs in which readCiHeal returns VIEW-… (from web-everything/web-everything#8162 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this PR's latest advisory review named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/operations/fix-run.mjs:875` — Add a `--repair-kind=ci-heal` case to we:fix-run-pr-text.test.mjs in which readCiHeal returns VIEW-TITLE/VIEW-BODY and the prompt must contain only REST-TITLE/REST-BODY.
2. `we:scripts/lib/review-precedents-io.mjs:228` — Add a case to the 'precedent citations' test in we:our-account.test.mjs: a stranger's comment with viewerDidAuthor true yields no citation. A more durable guard is one exported helper that ignores the viewer flag, plus a check:standards rule against spelling `viewerDidAuthor: false` inline.
3. `we:scripts/lib/review-precedents-io.mjs:199` — Add a check:standards rule that allows AUTOMATION_LOGINS/OPERATOR_LOGINS to be compared with a comment author only inside we:marker-authorship.mjs, and that flags reshaping a REST `user` to `{ login }` alone.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8162@9a03151a2b1aad00823f503d6df222ad46363431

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
