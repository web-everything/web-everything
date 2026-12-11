---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/lib/__tests__/mq-failure-evidence-soak.test.mjs", "we:scripts/lib/drain-mq-flake-rerun.mjs", "we:scripts/lib/__tests__/drain-mq-flake-rerun.test.mjs"]
dateOpened: "2026-12-11"
tags: []
---

# Prevention — Add the named restart/logging integration test and a deterministic acceptance-to-test mapping che… (from web-everything/web-everything#7819 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/lib/__tests__/mq-failure-evidence-soak.test.mjs:26` — Add the named restart/logging integration test and a deterministic acceptance-to-test mapping check requiring every acceptance guarantee to reference a named verification case.
2. `we:scripts/lib/drain-mq-flake-rerun.mjs:125` — Add an RC-6 case to we:scripts/lib/__tests__/mq-failure-evidence-soak.test.mjs: all-cancelled groups with maxFailures:3 must keep the pending (or chain) reason. More generally, add a review-lens or check:standards rule that every Acceptance/Pre-mortem 'unchanged' or 'keeps precedence' claim must name a test ID in the PR body.
3. `we:scripts/lib/__tests__/mq-failure-evidence-soak.test.mjs:25` — Map existing tests or add named cases for restarted-drain output, retryFailed precedence, and the maxFailures>1 path; enforce an explicit guarantee-to-test manifest in CI.
4. `we:scripts/lib/__tests__/mq-failure-evidence-soak.test.mjs:26` — Require each acceptance criterion to reference a named test and observable assertion, including a restart integration test for this criterion.
5. `we:scripts/lib/drain-mq-flake-rerun.mjs:125` — Add these cases to the parameterized rerun decision tests and require preservation guarantees to cite their named cases.
6. `we:scripts/lib/drain-mq-flake-rerun.mjs:80` — Add a test to we:drain-mq-flake-rerun.test.mjs: at maxFailures 3, an F,F,queued chain and an F,F,cancelled chain must both have reason 'rerun pending or incomplete; …'. More broadly, add a review-lens or lint rule against permissive boolean defaults (`let x = true`) that some loop paths never clear.
7. `we:scripts/lib/drain-mq-flake-rerun.mjs:13` — Add an integration test in we:mq-route-decline-exit.test.mjs that feeds an all-cancelled check history through mqSameHeadGuard with routeFirstFailure on and off. It should check that the retry-declined line names the route only when `routeOffered` is true, or that the text keeps an operator instruction when the route is not offered.
8. `we:scripts/lib/__tests__/mq-failure-evidence-soak.test.mjs` — Turn the #7747 live shape into a fixture in we:mq-route-decline-exit.test.mjs that checks the exact `mq-same-head-retry-declined` line. Also consider a `check:standards` rule that each Acceptance bullet must cite a test file and case name.
9. `we:scripts/lib/__tests__/mq-failure-evidence-soak.test.mjs:19` — Make the guarantee meaningful: pass an extreme `now` (e.g. 0 and far future) and check the reason does not change. Or drop the 'no now' claim from the acceptance.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#7819@123cc900666f764db0945ce3262d450910c624b6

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
