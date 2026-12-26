---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:src/_includes/block-descriptions/router.njk"]
dateOpened: "2026-12-26"
tags: []
---

# Prevention — Add a checked contract-to-test manifest and a gate requiring new router guarantees to reference e… (from web-everything/web-everything#8113 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:src/_includes/block-descriptions/router.njk:746` — Add a checked contract-to-test manifest and a gate requiring new router guarantees to reference existing named tests; this guard needs filing.
2. `we:src/_includes/block-descriptions/router.njk:1240` — Add the refusal-path test and include this guarantee in a checked contract-to-test manifest that gates new router requirements; this guard needs filing.
3. `we:src/_includes/block-descriptions/router.njk:1240` — Add a test beside 'one that navigates as it comes' in which the guard of the next page answers false, and expect `route-change` for the page that is shown again. For the whole class, add a check:standards rule that each MUST added to we:src/_includes/block-descriptions/router.njk is named by a test in we:router-example.spec.ts or listed as not testable with a reason.
4. `we:src/_includes/block-descriptions/router.njk:1240` — Add the named regression test asserting eventual, exactly-once route-change delivery after refusal, and require new behavioral contract statements to reference a named test.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8113@1516cf2420cd6f9e9018989783073914d1cbd01f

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
