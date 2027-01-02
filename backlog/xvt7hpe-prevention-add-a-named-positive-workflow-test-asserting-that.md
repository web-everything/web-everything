---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/deploy-access.test.mjs", "we:wrangler.toml", "we:tools/live-adapters/may-leave.mjs", "we:tools/live-adapters/__tests__/may-leave.test.mjs"]
dateOpened: "2027-01-01"
tags: []
---

# Prevention — Add a named positive workflow test asserting that valid hyphenated kinds pass validation and their addres… (from plateauapp/plateau-app#457 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this PR's latest advisory review named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/deploy-access.test.mjs:303` — Add a named positive workflow test asserting that valid hyphenated kinds pass validation and their addresses are probed, and reference that case in the acceptance table.
2. `we:wrangler.toml:67` — A check before the deploy that asks each address in LIVE_KINDS without a key and stops when one answers with the sign-in's redirect, so that a missing exception is seen before the release.
3. `we:tools/live-adapters/may-leave.mjs:10` — A test that runs every name in SENT_KINDS through the workflow's own list check, so that the comment can point to the test and need not restate the rule.

Idempotency key (do not edit): approval-prevention-key:plateauapp/plateau-app#457@e7aaa8d264567b00aa0f43c24b65901c73d57f7f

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
