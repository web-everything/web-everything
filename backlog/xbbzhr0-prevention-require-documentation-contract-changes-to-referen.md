---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:src/_includes/block-descriptions/router.njk"]
dateOpened: "2026-12-24"
tags: []
---

# Prevention — Require documentation contract changes to reference named executable tests; include overlapping p… (from web-everything/web-everything#7988 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:src/_includes/block-descriptions/router.njk:194` — Require documentation contract changes to reference named executable tests; include overlapping primary and outlet routes in the selection regression suite.
2. `we:src/_includes/block-descriptions/router.njk:439` — Require named test mappings for documented API contracts and executable cases that distinguish omitted configuration from explicit overrides.
3. `we:src/_includes/block-descriptions/router.njk:452` — Require documented getter defaults to map to tests asserting exact results when their source attributes are absent.
4. `we:src/_includes/block-descriptions/router.njk:194` — File a FrontierUI card to run the enter guard of every matched route before stamping, or to choose the primary route by outlet and warn when an outlet route has a guard. Add named `RouteViewElement` tests for 'outlet route listed before a guarded primary' and 'guarded outlet route'. Until then, add one sentence to the page saying which guard runs.
5. `we:src/_includes/block-descriptions/router.njk:440` — Add a FrontierUI test with no precedence provided: a template route and a code route on the same path, asserting that the template content is stamped and that both are still in `el.routes`.
6. `we:src/_includes/block-descriptions/router.njk:440` — Add a claim-to-test mapping for API documentation and a deterministic check that referenced test files and named cases exist; include explicit default-value cases. This guard needs future tracking.
7. `we:src/_includes/block-descriptions/router.njk:439` — Add a documentation-contract test manifest mapping each guarantee to an actual named test, with a deterministic check that referenced tests exist; include explicit default-value and configuration-override cases.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#7988@f80390bd29e901763212c31999b1c45366648fb9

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
