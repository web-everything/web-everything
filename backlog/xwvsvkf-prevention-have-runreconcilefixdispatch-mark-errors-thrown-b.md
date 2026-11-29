---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/conveyor/orphan-fix-round.mjs", "we:scripts/conveyor/__tests__/orphan-fix-round.test.mjs", "we:scripts/conveyor/reconcile-fix-dispatch.mjs", "we:backlog/8727-select-soak-wrappers-for-changed-scenarios.md", "we:backlog/8729-isolate-orphan-attempt-roots-in-test-harnesses.md", "we:scripts/conveyor/__tests__/reconcile-fix-dispatch.test.mjs"]
dateOpened: "2026-11-29"
tags: []
---

# Prevention — Have runReconcileFixDispatch mark errors thrown before its first possible resume or spawn with la… (from web-everything/web-everything#7601 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:
1. `we:scripts/conveyor/orphan-fix-round.mjs:590` — Have runReconcileFixDispatch mark errors thrown before its first possible resume or spawn with launchNotStarted, have defaultRedispatch honour that, and add a named test where a stale-guard throw leaves pending:false. File as a backlog item; cards 8726-8729 do not cover it.
2. `we:scripts/conveyor/orphan-fix-round.mjs:346` — Return the confirmed launch and the uncertainty as separate fields, and add a test asserting that a confirmed cold launch still posts its marker while the reservation stays pending.
3. `we:scripts/conveyor/__tests__/orphan-fix-round.test.mjs:83` — Already filed as backlog/8726: one isolating case per predicate, a byte-count assertion on attemptFs.readSync, and mutation checks. The card is filed but the gate does not exist yet.
4. `we:scripts/conveyor/reconcile-fix-dispatch.mjs:1930` — Add a dispatchFix case with wrapFix:true and a WORKER_LAUNCH_REFUSED launch that expects launchUncertain to be empty; append it to card 8726.
5. `we:scripts/conveyor/__tests__/orphan-fix-round.test.mjs:58` — S2.3 is filed as backlog/8729: refuse the default attemptRoot under test without a scratch root, with a negative test.
6. `we:scripts/conveyor/reconcile-fix-dispatch.mjs:1930` — Add a launchUncertain case with wrapFix:true and a refusing launchWrapped that expects an empty list; file it alongside backlog 8726, which does not include it.
7. `we:backlog/8729-isolate-orphan-attempt-roots-in-test-harnesses.md:13` — Require named planned cases for both environment forms, asserting every observed write destination or refusal before any write, and validate those mappings with a backlog-card gate.
8. `we:backlog/8727-select-soak-wrappers-for-changed-scenarios.md:15` — Add a deterministic acceptance-to-test mapping gate and name planned selection and shard-runner integration cases in this card.
9. `we:backlog/8729-isolate-orphan-attempt-roots-in-test-harnesses.md:15` — Implement the filed negative test and enforce scratch coordination roots at harness entry, including explicitly empty environments.

Already tracked on open cards (recorded there as "Also raised by", not refiled): finding 7 → #5473, finding 8 → #5473, finding 9 → #6964.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#7601@5ea5e36e4ccd6b1643a2252593cbc86c0509025f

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
