---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:docs/agent/testing.md"]
dateOpened: "2026-12-13"
tags: []
---

# Prevention — Deep-prep step: when a step changes a documented runtime rule, search docs/ and script headers fo… (from web-everything/web-everything#7829 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:docs/agent/testing.md:6070` — Deep-prep step: when a step changes a documented runtime rule, search docs/ and script headers for the old command or phrase (here `unsaturated` or `idle host` with `vitest run`) and put the hits in Scope. A deterministic doc-to-code pin for this rule would be a new check:standards rule.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#7829@454075e0018c2228824923954f85b30d75db5c68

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
