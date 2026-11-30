---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/lib/drain-merge-strategy.mjs", "we:scripts/lib/merge-queue-enqueue.mjs", "we:scripts/settings/merge-queue.json", "we:scripts/lib/__tests__/drain-merge-strategy.test.mjs", "we:scripts/lib/__tests__/merge-queue-enqueue.test.mjs"]
dateOpened: "2026-11-30"
tags: []
---

# Prevention — Add a named test that builds the strategy with quiet:true and asserts the jump outcome and settin… (from web-everything/web-everything#7718 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/lib/drain-merge-strategy.mjs:698` — Add a named test that builds the strategy with quiet:true and asserts the jump outcome and setting lines still reach `log` (or the enqueue result carries `jump`); write operational evidence with log.write, not say.
2. `we:scripts/lib/merge-queue-enqueue.mjs:368` — Review lens: an optional priority or optimisation input that is unreadable must degrade to the base path; pin it with a test asserting one ordinary mutation.
3. `we:scripts/lib/merge-queue-enqueue.mjs:415` — Add a table test asserting that every result returned after a refused jump carries jump.error.
4. `we:scripts/settings/merge-queue.json:11` — Add a test that resolves mainFixJump from the real we:scripts/settings/merge-queue.json with an empty env and expects {value:'on', source:'settings'}.
5. `we:scripts/lib/__tests__/drain-merge-strategy.test.mjs` — Add a deterministic integration regression test exercising real signal resolution for green main, stale evidence, and remote candidates, and require it in the merge-queue test gate.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#7718@2fcb99bdde6d0b2ba7c721bd720c174d87b6f202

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
