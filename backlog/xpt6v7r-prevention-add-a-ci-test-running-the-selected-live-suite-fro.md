---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:.github/workflows/live-tests.yml", "we:scripts/ci/__tests__/scheduled-and-release-fetch.test.mjs"]
dateOpened: "2026-12-23"
tags: []
---

# Prevention — Add a CI test running the selected live suite from a depth-one checkout, with a named assertion c… (from web-everything/web-everything#7951 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:.github/workflows/live-tests.yml:31` — Add a CI test running the selected live suite from a depth-one checkout, with a named assertion covering successful operation without additional history.
2. `we:scripts/ci/__tests__/scheduled-and-release-fetch.test.mjs:70` — Make the asserted contract explicitly about adding no per-step publishing timeout, and add a workflow validation rule that evaluates effective job and step limits whenever an execution-budget guarantee is claimed.
3. `we:scripts/ci/__tests__/scheduled-and-release-fetch.test.mjs:31` — Add a deterministic workflow check: every `steps.<id>` used in an `if:` must match an earlier step id in the same job (actionlint does this), and a `| tee` run step must use pipefail or exit with PIPESTATUS. At minimum, assert the live step's id, continue-on-error and PIPESTATUS exit in this test.
4. `we:scripts/ci/__tests__/scheduled-and-release-fetch.test.mjs:71` — In the same test, also assert that the publish job has no `timeout-minutes`, or that any job limit exceeds the sum of the step limits plus a stated allowance for publishing.
5. `we:scripts/ci/__tests__/scheduled-and-release-fetch.test.mjs:72` — Add a deterministic workflow validation test that resolves inherited and default timeouts and checks the documented timeout contract; narrow this guarantee to the absence of an additional step deadline.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#7951@50f9c508bee58d092d165e4ac56b3225c5599c31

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
