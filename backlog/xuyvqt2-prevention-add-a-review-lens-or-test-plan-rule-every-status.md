---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/operations/operator-controls.mjs", "we:scripts/lib/__tests__/operator-hold-sticky.test.mjs", "we:docs/agent/operator-ops.md", "we:scripts/operations/__tests__/operator-controls.test.mjs"]
dateOpened: "2026-11-29"
tags: []
---

# Prevention — Add a review lens or test-plan rule: every status the docs say a control reports needs one test p… (from web-everything/web-everything#7675 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/operations/operator-controls.mjs:186` — Add a review lens or test-plan rule: every status the docs say a control reports needs one test per code path that can produce it (sink result and plan-time verdict). A cheap deterministic alternative is a test that runs finishOperatorControl once for each documented status string from we:docs/agent/operator-ops.md.
2. `we:scripts/lib/__tests__/operator-hold-sticky.test.mjs:83` — Add negative fixtures to the no-remover guard for prefix-based and keep-list/replace-all removals, or add a write-side invariant in the shared label provider that refuses any edit whose resulting set drops hold:operator unless it is the sanctioned PR-HOLD-RELEASE path.
3. `we:docs/agent/operator-ops.md:53` — A review lens or standards rule: every clause of a compound doc guarantee in we:docs/agent/operator-ops.md must cite a named test. Concretely, add a drain admission test with labels null or [{}] that asserts it defers.
4. `we:docs/agent/operator-ops.md:53` — Add a deterministic drain regression test covering missing and malformed label evidence and asserting that neither enqueue nor direct merge is invoked.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#7675@c2463f2fbb30f323a6f52918237922035361ebc8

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
