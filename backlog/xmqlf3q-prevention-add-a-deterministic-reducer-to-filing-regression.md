---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/operations/review-pr.mjs", "we:scripts/operations/review-extra-seats.mjs", "we:scripts/lib/review-red-team-policy.mjs", "we:scripts/lib/review-security-history.mjs", "we:scripts/lib/protected-path-floor.mjs", "we:scripts/operations/__tests__/review-pr.test.mjs", "we:scripts/operations/__tests__/review-extra-seats.test.mjs", "we:scripts/lib/__tests__/review-red-team-policy.test.mjs", "we:scripts/lib/__tests__/review-security-history.test.mjs", "we:scripts/lib/__tests__/protected-path-floor.test.mjs"]
dateOpened: "2026-12-29"
tags: []
---

# Prevention — Add a deterministic reducer-to-filing regression test named "files non-referred deferred advisory… (from web-everything/web-everything#8148 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this PR's latest advisory review named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/operations/review-pr.mjs:3188` — Add a deterministic reducer-to-filing regression test named "files non-referred deferred advisory findings as follow-ups", asserting that an accepted later round files the finding exactly once.
2. `we:scripts/operations/review-extra-seats.mjs` — Add a deterministic production-path test named "persists break history before dependent publication", asserting call order and publication behavior when persistence fails.
3. `we:scripts/operations/review-extra-seats.mjs:1668` — Add a named case to we:scripts/operations/__tests__/review-red-team.test.mjs that records the call order of io.append and io.postComment for a confirmed break and asserts every append comes first.
4. `we:scripts/lib/review-red-team-policy.mjs:199` — Add direct unit cases for followUpOnly (seat judgeSecurity with a harmless category; humanRequired true) and for redTeamSkipMayRestart (each deferral flag), and add mutation checks for the guard lines of the policy module.
5. `we:scripts/lib/review-security-history.mjs:44` — Make the producer test table-driven over every `to` value of buildVerdictComment, and add the accept, clear-human and restamp headings to REVIEW_LEADS.
6. `we:scripts/lib/review-red-team-policy.mjs:106` — Add these phrases to the table test 'the effects a review names in plain words count' and to SECURITY_WORDS; longer term, have the juror schema require an explicit yes or no on whether the finding could let somebody in.
7. `we:scripts/lib/protected-path-floor.mjs:78` — Add a test that walks the relative imports of we:scripts/operations/review-pr.mjs and fails for each module that is neither on the floor nor on a list of exceptions with reasons.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8148@caa01dfed5be7978c829be4de829bd0ae1925278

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
