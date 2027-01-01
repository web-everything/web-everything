---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/operations/__tests__/review-red-team.test.mjs", "we:scripts/operations/review-extra-seats.mjs", "we:scripts/lib/red-team-withheld-publish.mjs", "we:scripts/operations/__tests__/review-extra-seats.test.mjs", "we:scripts/lib/__tests__/red-team-withheld-publish.test.mjs"]
dateOpened: "2027-01-01"
tags: []
---

# Prevention — Add a deterministic test using production timeout settings and a controlled clock to assert that… (from web-everything/web-everything#8340 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this PR's latest advisory review named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/operations/__tests__/review-red-team.test.mjs` — Add a deterministic test using production timeout settings and a controlled clock to assert that fallback cannot precede the maximum publication window; this guard needs filing.
2. `we:scripts/operations/review-extra-seats.mjs:1926` — Add a parameterized regression test for omitted post and post=true, with publication otherwise eligible, and require the postComment spy to remain untouched; this guard needs filing.
3. `we:scripts/lib/red-team-withheld-publish.mjs:82` — Extend the existing real-lock test group in we:review-red-team-whole-form.test.mjs: hold the lock file from a child process, call publishStoredRedTeamResult with its default lock and through createRedTeamIo, and expect 'retry' with no post. Also assert that tries times the evidence lock timeout exceeds the hold plus one post.
4. `we:scripts/operations/review-extra-seats.mjs:1926` — Add a test that runs runRedTeam with a replay payload and no post argument and expects no list and no post call.
5. `we:scripts/operations/review-extra-seats.mjs:1824` — Add one test per line: a break that lands during the comment read of a direct post, a slow ruled publication, and a status with one matched finding plus one extra finding that says 'no'. Run a per-line mutation check on files of the protected list.
6. `we:scripts/lib/red-team-withheld-publish.mjs:193` — When no whole row exists and a status finding says couldBeSecurity false, hold the head; add table tests for no row, an unfinished row and a failed row.
7. `we:scripts/operations/review-extra-seats.mjs:2457` — Set post to false for a replay payload in completeRedTeam, and test both entry points.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8340@365602bd462026d06897e4a464e8358a704b6084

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
