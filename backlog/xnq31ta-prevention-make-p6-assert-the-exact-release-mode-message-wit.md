---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/conveyor/stand-down-answer.mjs", "we:scripts/operations/__tests__/promote-draft-pr-dispatch.test.mjs", "we:scripts/conveyor/__tests__/stand-down-answer.test.mjs"]
dateOpened: "2026-12-02"
tags: []
---

# Prevention — Make P6 assert the exact release-mode message, with no (reason) suffix, and inject a readRedTeamS… (from web-everything/web-everything#7768 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/conveyor/stand-down-answer.mjs:136` — Make P6 assert the exact release-mode message, with no ` (<reason>)` suffix, and inject a `readRedTeamStatus` spy that must not be called in release mode. More generally, add a review lens or lint rule: when a refusal message becomes a prefix shared by several branches, existing `toThrow(substring)` assertions need tightening to exact matches.
2. `we:scripts/operations/__tests__/promote-draft-pr-dispatch.test.mjs:762` — In the prep template, have each Acceptance row name the exact test file, test name and expected reason or kind for every site. A preparation-review lens should reject rows whose stated reason cannot be reached at a site because an earlier guard catches the input first.
3. `we:scripts/conveyor/stand-down-answer.mjs:136` — Add a we:stand-down-answer.test.mjs case: a `--release-for=A --preview` run on a PR with red-team:pending throws 'red-team:pending, a security verdict is not final' with no parenthesised reason, and readRedTeamStatus is never called. More broadly, add a review-lens or check:standards rule that each 'keeps its refusal' / 'still refuses' sentence in a changed .md is backed by a test that matches its message.
4. `we:scripts/conveyor/stand-down-answer.mjs:136` — Add a parameterized regression test covering pending admission across ordinary and release modes, with absent, unreadable, and present status; require it in the existing test gate.
5. `we:scripts/conveyor/stand-down-answer.mjs:136` — Add a parameterized regression test covering ordinary and release modes with identical pending labels and explicitly absent stored status; release mode must refuse before writing.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#7768@4c70637795e3e2252198d3475a510af3de7cecf3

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
