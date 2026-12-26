---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/readiness/remote-exec.mjs", "we:scripts/readiness/__tests__/heavy-admission-outside-words.test.mjs", "we:scripts/lib/forge-share.mjs", "we:scripts/lib/trim-log.mjs", "we:scripts/readiness/__tests__/remote-exec.test.mjs", "we:scripts/lib/__tests__/forge-share.test.mjs", "we:scripts/lib/__tests__/trim-log.test.mjs"]
dateOpened: "2026-12-26"
tags: []
---

# Prevention — Add a deterministic regression test using a thenable that invokes its fulfillment handler, assert… (from web-everything/web-everything#8097 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/readiness/remote-exec.mjs` — Add a deterministic regression test using a thenable that invokes its fulfillment handler, asserting that the fallback sink remains unused.
2. `we:scripts/readiness/__tests__/heavy-admission-outside-words.test.mjs` — Extend the named test to count accesses per property and assert exactly one access for each permitted resource field.
3. `we:scripts/lib/forge-share.mjs:183` — Collect the reads in an array and assert the sorted list has no duplicates, or use a getter that returns a number first and text second. For the class: a mutation check in review that breaks each guarantee stated in an added comment.
4. `we:scripts/lib/trim-log.mjs:49` — Add a test with a set-group parent folder that reads the temporary folder's mode before the rename and expects the bit to be kept. For the class: the same mutation check on guarantees stated in added comments.
5. `we:scripts/readiness/__tests__/heavy-admission-outside-words.test.mjs:438` — Extend the named test with per-field access counters and assert exactly one access for every expected field; run it in the existing test gate.
6. `we:scripts/readiness/remote-exec.mjs` — Add a deterministic callback compatibility test covering successful thenables alongside the rejection cases.
7. `we:scripts/readiness/__tests__/heavy-admission-outside-words.test.mjs` — Replace the Set with per-property counters and assert exactly one access for each permitted resource field.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8097@1a60a119cc7fa0dcbb85685302964608ea7cf939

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
