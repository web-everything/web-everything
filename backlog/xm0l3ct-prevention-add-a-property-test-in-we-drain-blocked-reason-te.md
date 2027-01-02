---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/lib/drain-blocked-reason.mjs", "we:scripts/lib/__tests__/drain-blocked-reason.test.mjs"]
dateOpened: "2027-01-02"
tags: []
---

# Prevention — Add a property test in we:drain-blocked-reason.test.mjs. Build reasons through scanTestTampering… (from web-everything/web-everything#8398 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this PR's latest advisory review named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:
1. `we:scripts/lib/drain-blocked-reason.mjs:186` — Add a property test in we:drain-blocked-reason.test.mjs. Build reasons through scanTestTampering from every finding kind, with paths made of kind prefixes, suffixes and separators, and assert that the exemption is never given when a non-removal finding is present. The previous review asked for this test, and the new card does not file it.

Already tracked on open cards (recorded there as "Also raised by", not refiled): finding 1 → #5360, finding 3 → #5473.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8398@3ae8fab54b632b482376da9143c3e579290a822f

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
