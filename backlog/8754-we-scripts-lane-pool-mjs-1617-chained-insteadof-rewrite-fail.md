---
bornAs: xa5ebzo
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

- [A1] **Executable** — a new test in the lane-pool test file, run with `npx vitest run` on that file, sets two chained global insteadOf rewrites (mirror/ to ../../../origin/, then /w/origin/ to /missing/); it fails before the fix (probe returns ok:false) and passes after, with both the direct lookup and the probe succeeding.
- [A2] **Must** — on a real probe failure (origin unreachable) the probe still returns ok:false and refuses growth; only the second-rewrite case is loosened. Docs, config and data inputs are not affected: only the origin URL string is handled.

Hint: a card that loosens a refusal needs two Must lines — what happens on error (refuse), and every input kind besides source code (docs, config, data) that the loosening must still treat cautiously.

Hint: For any receive or write endpoint, specify the body-size cap, rate limit, CSRF/origin check, and protection against abuse of state-resetting triggers; mirror each in the port test plan, or explain why it does not apply.

## Non-goals

- [N1] Does not change the protocol allowlist (set after the rewrite decision, :1622-1628) and does not let lane config influence the rewrite (:1609-1612).

## Edge cases this change must handle

One line per class: either the handling, or `n/a: <why>`.

1. **Untrusted text** — the resolved origin URL comes from the operator's global git config, not lane or PR content; keep the lane config excluded (:1609-1612).
2. **Truncated reads** — n/a: the probe reads one short ls-remote URL line.
3. **Shared state files** — n/a: no shared state file is written by this probe.
4. **Fail closed** — keep it: any real ls-remote failure still returns ok:false and refuses pool growth (:1631).
5. **Identity scoping** — n/a: the probe is per origin, not per session or lane.
6. **State over time** — n/a: the probe runs fresh on each acquire.
7. **Who wrote it** — the second rewrite is written by the operator's own global git config; treat it as trusted but never let it widen the protocol allowlist.
