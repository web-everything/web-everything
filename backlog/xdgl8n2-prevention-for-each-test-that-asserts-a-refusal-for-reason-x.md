---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/__tests__/held-cards-io.test.mjs", "we:scripts/held-cards.mjs", "we:skills-src/held-cards/SKILL.md", "we:scripts/__tests__/held-cards.test.mjs"]
dateOpened: "2026-12-05"
tags: []
---

# Prevention — For each test that asserts a refusal for reason X, assert on reasons (or the BUSY text) that X is… (from web-everything/web-everything#7795 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/__tests__/held-cards-io.test.mjs:484` — For each test that asserts a refusal for reason X, assert on `reasons` (or the BUSY text) that X is present, so a masking cause fails the assertion. A cheap mutation-probe pass on new guards would also catch it.
2. `we:scripts/held-cards.mjs:96` — Pass `truncatedAt` (or the reason string) into quietVerdict, or export the constant from the pure module and import it in the IO module, so there is one source of truth.
3. `we:skills-src/held-cards/SKILL.md:30` — Add a deterministic test that changes the observed queue while filing waits for its lock, then asserts that the updated busy verdict prevents lane acquisition and list modification.
4. `we:skills-src/held-cards/SKILL.md:30` — Add a deterministic regression test controlling lock acquisition and PR-count responses; require it to fail when the verdict check moves before acquisition.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#7795@cb9666f583435702d5dbab39fcd98d99d284454c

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
