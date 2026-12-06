---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:skills-src/held-cards/SKILL.md"]
dateOpened: "2026-12-05"
tags: []
---

# Prevention — Add a contract test in the open-pr suite that a body ending in the queue-request line is publishe… (from web-everything/web-everything#7798 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:skills-src/held-cards/SKILL.md:67` — Add a contract test in the open-pr suite that a body ending in the queue-request line is published with that line exactly once. Alternatively, reword the prose to describe only what `file` writes.
2. `we:skills-src/held-cards/SKILL.md:66` — Add a deterministic publication-boundary integration test asserting exactly one standalone queue-request line in the final body, including publisher stamps.
3. `we:skills-src/held-cards/SKILL.md:67` — Add a deterministic publisher integration test asserting exactly one standalone queue-request line in the resulting published body, including publisher stamps.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#7798@966670349fd94f17a58224312944d59f32c95ab9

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
