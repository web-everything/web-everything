---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/operations/codex-delivery-provider.mjs", "we:scripts/lib/codex-model-routing.mjs", "we:scripts/operations/__tests__/codex-delivery-provider.test.mjs", "we:scripts/lib/__tests__/codex-model-routing.test.mjs"]
dateOpened: "2026-12-30"
tags: []
---

# Prevention — Add the parameterized delivery test and a deterministic mutation gate requiring removal of each o… (from web-everything/web-everything#8196 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/operations/codex-delivery-provider.mjs:365` — Add the parameterized delivery test and a deterministic mutation gate requiring removal of each operand check to fail its corresponding case.
2. `we:scripts/lib/codex-model-routing.mjs:66` — Add a case to we:scripts/probes/codex-start-list-real-check.mjs that reads the Commands section of `codex exec --help` and fails when a name is neither `resume` nor in REFUSED_SUBCOMMANDS. Add `fork` to the set and to the worker-wrapper refusal table.
3. `we:scripts/operations/codex-delivery-provider.mjs:365` — Use one table-driven test per argv builder that passes a dash-leading value for every path, prompt and id parameter and expects a refusal. Add a check:standards rule that each assertCodexOperand(..., '<name>') label appears in a test.
4. `we:scripts/lib/codex-model-routing.mjs:98` — Change the probation-run-realio test to start codex-direct-task with a made-up codex and assert the hooks setting the final child gets. Then correct the three comments to name card 4674.
5. `we:scripts/lib/codex-model-routing.mjs:96` — Add a test that finds every script that uses CODEX_OUTSIDE_ACCESS_OFF and requires each one to apply CODEX_GIT_PINS_ENV or to be listed as an exception with its reason.
6. `we:scripts/operations/codex-delivery-provider.mjs:365` — Add the parameterized delivery test to the normal CI test gate so removing any operand check deterministically fails its corresponding case.
7. `we:scripts/operations/codex-delivery-provider.mjs:365` — Add parameterized tests in we:scripts/operations/__tests__/codex-delivery-provider.test.mjs asserting rejection for each guarded operand, and run them in the existing test gate.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8196@60e2d4557a9552f636950595551d3505204abbea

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
