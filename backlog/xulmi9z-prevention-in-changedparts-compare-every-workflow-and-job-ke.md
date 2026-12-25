---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/__tests__/deploy-security.test.mjs"]
dateOpened: "2026-12-25"
tags: []
---

# Prevention — In changedParts, compare every workflow and job key except steps and name, so an unlisted key suc… (from web-everything/web-everything#8044 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/__tests__/deploy-security.test.mjs:356` — In changedParts, compare every workflow and job key except `steps` and `name`, so an unlisted key such as `env`, `defaults` or `container` turns the test red. Add a sample that changes `DEPLOY_SHA`.
2. `we:scripts/__tests__/deploy-security.test.mjs:383` — Add named tests that the `Refuse an unverified SHA` step comes first and exits non-zero on refusal (run its script with a stubbed `gh`), and that the WE checkout `ref` is `${{ env.DEPLOY_SHA }}`. Keep this open on card 3810.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8044@4b0dc121f1aadf4197939f1c04c780af28879dfc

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
