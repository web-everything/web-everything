---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:skills-src/conveyor/__tests__/launchd-templates.test.mjs", "we:skills-src/conveyor/launchd/com.we.resource-sampler.plist.example"]
dateOpened: "2026-12-01"
tags: []
---

# Prevention — Derive the launchd/ list from readdirSync and require the install line in every template that con… (from web-everything/web-everything#7750 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:skills-src/conveyor/__tests__/launchd-templates.test.mjs:41` — Derive the launchd/ list from readdirSync and require the install line in every template that contains /Users/example.
2. `we:skills-src/conveyor/launchd/com.we.resource-sampler.plist.example:6` — Have the test require the install line to be the last non-blank line before '--&gt;'.
3. `we:skills-src/conveyor/__tests__/launchd-templates.test.mjs:40` — Add a scoped lint restriction against filesystem-write imports in this text-only template suite, keeping synthetic mutations in memory.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#7750@b0964ea8223e3f131ec99ab75bd9dafc5ffa27d6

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
