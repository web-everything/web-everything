---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:tests/interaction/router-example.spec.ts", "we:src/_includes/block-descriptions/router.njk"]
dateOpened: "2026-12-26"
tags: []
---

# Prevention — Control elapsed time in freshness tests and add a deterministic harness check using a short posit… (from web-everything/web-everything#8113 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:tests/interaction/router-example.spec.ts:1280` — Control elapsed time in freshness tests and add a deterministic harness check using a short positive freshness duration, alongside zero and the sample duration.
2. `we:src/_includes/block-descriptions/router.njk:1240` — Add a test beside 'one that navigates as it comes': the component navigates to /app/asked while its guard answers false, then assert that the changes contain /app/x. For the whole class, a check could require each new MUST on the Router page to be named by a test title or an adapter flag.
3. `we:src/_includes/block-descriptions/router.njk:746` — Add a `speculationRules` flag to the adapter's `features`, with a test that is skipped when it is false and otherwise asserts that no script[type=speculationrules] matches location.href. The check that ties each MUST or rule to a test title or flag would cover this too.
4. `we:tests/interaction/router-example.spec.ts:148` — In the same validation test, assert that the keys of `adapter.features` equal those of `sample.features` and that every value is a boolean.
5. `we:tests/interaction/router-example.spec.ts:1267` — Control the freshness clock during reuse assertions and add a deterministic adapter-matrix test using freshFor = 0.5 that verifies reuse before expiry and a new load after expiry.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8113@07eea00f9ef8515a04283ae370bfe1f795b5a57e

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
