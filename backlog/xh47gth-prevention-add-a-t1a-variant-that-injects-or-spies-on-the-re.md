---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/lib/__tests__/review-run-index.test.mjs"]
dateOpened: "2026-12-13"
tags: []
---

# Prevention — Add a T1a variant that injects or spies on the read primitive (or stubs statSync and readFileSync… (from web-everything/web-everything#7849 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/lib/__tests__/review-run-index.test.mjs:945` — Add a T1a variant that injects or spies on the read primitive (or stubs statSync and readFileSync) and asserts that readFileSync is never called when the stat size is over FULL_MAX_BYTES. Also add a review-lens rule: any size-limit test must assert on the bytes read or the read range, not only on the result.
2. `we:scripts/lib/__tests__/review-run-index.test.mjs:1` — Add a PR-template or write-gate check that requires the Risks and Test plan sections to be quoted inline in the PR body, or the prep doc to be committed somewhere a reviewer can read it.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#7849@86ec39eb978095ed47adc80d564729132953ffc2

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
