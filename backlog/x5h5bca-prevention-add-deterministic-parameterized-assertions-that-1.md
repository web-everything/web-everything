---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/lib/codex-model-routing.mjs", "we:scripts/__tests__/codex-start-guard-variables.test.mjs", "we:scripts/operations/__tests__/worker-wrapper.test.mjs", "we:scripts/lib/agent-launch.mjs", "we:scripts/lib/__tests__/codex-model-routing.test.mjs", "we:scripts/lib/__tests__/agent-launch.test.mjs"]
dateOpened: "2026-12-29"
tags: []
---

# Prevention — Add deterministic parameterized assertions that 149 is omitted and both 150 and 300 reach the chi… (from web-everything/web-everything#8182 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/lib/codex-model-routing.mjs:79` — Add deterministic parameterized assertions that 149 is omitted and both 150 and 300 reach the child unchanged.
2. `we:scripts/__tests__/codex-start-guard-variables.test.mjs:32` — Add we:scripts/lib/github-app-identity.mjs to ALSO, or follow the imports of ALSO files too, so the existing test fails until WE_DELIVERY_BOT_LOGINS and WE_DELIVERY_IDENTITY are placed.
3. `we:scripts/operations/__tests__/worker-wrapper.test.mjs:111` — Add one table test that runs the environment builder of every start kind (build, worker, delivery, judge, launched agent) with a strict value for each name in CHECK_ENV_NAMES and expects every one in the child.
4. `we:scripts/lib/agent-launch.mjs:123` — Add a case to we:agent-launch.test.mjs that sets every CHECK_ENV_NAMES name in the caller only and states exactly which ones may reach the child; then word the comment to match.
5. `we:scripts/lib/codex-model-routing.mjs:78` — Add a deterministic boundary test covering values below, equal to, and above the minimum, with assertions on the resulting child environment.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8182@7cc99f6098067992933fedd82d3dd3bd02e44fe2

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
