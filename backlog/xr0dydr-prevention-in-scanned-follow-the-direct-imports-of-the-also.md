---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/__tests__/codex-start-guard-variables.test.mjs"]
dateOpened: "2026-12-29"
tags: []
---

# Prevention — In scanned(), follow the direct imports of the ALSO files too, or at least add we:scripts/lib/git… (from web-everything/web-everything#8182 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/__tests__/codex-start-guard-variables.test.mjs:36` — In scanned(), follow the direct imports of the ALSO files too, or at least add we:scripts/lib/github-app-identity.mjs to ALSO. Then place WE_DELIVERY_BOT_LOGINS with the same cut to our own bots as WE_AUTOMATION_LOGINS. The existing test then fails on any such name.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8182@c0ce9069fcf40bd36bf05d1d03b9167e769b782b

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
