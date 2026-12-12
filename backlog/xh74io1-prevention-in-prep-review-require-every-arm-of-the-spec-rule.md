---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/__tests__/codex-direct-task.test.mjs"]
dateOpened: "2026-12-12"
tags: []
---

# Prevention — In prep review, require every arm of the Spec rule to map to a named Test plan case. File it as a… (from web-everything/web-everything#7827 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/__tests__/codex-direct-task.test.mjs` — In prep review, require every arm of the Spec rule to map to a named Test plan case. File it as a backlog item; a read-throw-past-deadline case beside T5 closes this instance.
2. `we:scripts/__tests__/codex-direct-task.test.mjs` — Add a review-lens rule (delivery-loop mandate): when two tests pin different outcomes for paired inputs (sync/async, early/late), they must differ on exactly one variable, and the asymmetry must be named as intended in a comment or the module header. A deterministic gate would not be reliable here.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#7827@72f2ad63c066ddab25172bebfa1ec3bfad463c67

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
