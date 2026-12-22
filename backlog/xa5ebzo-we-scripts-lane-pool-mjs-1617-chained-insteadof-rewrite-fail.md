---
kind: story
size: 2
status: open
scope: ["we:scripts/lane-pool.mjs"]
dateOpened: "2026-12-21"
tags: []
---

# we:scripts/lane-pool.mjs:1617 chained insteadOf rewrite fails closed on absolute alias path

Red-team follow-up from judge ruling PR-EXIT-JUDGE-7823-7839-2026-12-21 for PR 7823. In we:scripts/lane-pool.mjs after resolving a relative alias at :1618, the absolute path goes back through Git at :1630 so a second operator-set insteadOf rewrite can apply. The probe then returns ok:false and a full pool cannot grow. It fails closed and is not a security weakening. Fix: pass the resolved path to Git with url rewriting off for that one call, or run ls-remote from the lane parent dir keeping the alias. Add a test with two chained rewrites where both the direct lookup and the probe succeed.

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
