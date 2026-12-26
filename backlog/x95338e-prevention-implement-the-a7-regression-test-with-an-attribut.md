---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/lib/__tests__/lane-salvage-config.test.mjs", "we:scripts/lib/lane-salvage.mjs", "we:scripts/lib/__tests__/lane-salvage.test.mjs"]
dateOpened: "2026-12-26"
tags: []
---

# Prevention — Implement the A7 regression test with an attribute-selected account filter that changes bytes, an… (from web-everything/web-everything#8068 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this PR's latest advisory review named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/lib/__tests__/lane-salvage-config.test.mjs` — Implement the A7 regression test with an attribute-selected account filter that changes bytes, and assert the resulting saved content; run it as an automated regression gate.
2. `we:scripts/lib/lane-salvage.mjs:427` — Add a case to we:scripts/lib/__tests__/lane-salvage-config.test.mjs: a worktree in an ignored folder whose `config.worktree` names a filter program is refused and the marker file is absent. Name it in A7 of card xf0xl9m, which lists the other guards of this change that still need a test. As a gate for the class: a source scan that requires every literal `git status`, `git add` or `git hash-object --stdin-paths` call in we:scripts/lib/lane-salvage.mjs to use `readWithoutOwnFilters` or carry a named exemption.
3. `we:scripts/lib/__tests__/lane-salvage-config.test.mjs` — Implement the planned test with an active attribute-selected account filter and assert the resulting saved content and unchanged-file classification.
4. `we:scripts/lib/lane-salvage.mjs` — Implement A8 as a regression gate: create a complete save, widen its permissions, reuse it, and assert owner-only modes throughout the returned save.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8068@8e97fc7ba94ca96d4bffbf3739eac824a1f23b5f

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
