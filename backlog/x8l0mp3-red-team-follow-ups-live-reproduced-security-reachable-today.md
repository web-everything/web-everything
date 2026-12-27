---
kind: story
size: 2
status: open
scope: ["we:scripts/lib/could-let-somebody-in.mjs"]
dateOpened: "2026-12-26"
tags: []
---

# Red-team follow-ups [live-reproduced, security-reachable-today] from web-everything/web-everything#8106 (head 75c5404d6)

Filed mechanically by the red-team gate: the post-accept red team on web-everything/web-everything#8106 (reviewed head `75c5404d6d7a542bd39d85eecbb2a48d43c61432`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:scripts/lib/could-let-somebody-in.mjs:26` — (failing-input, degraded) we:npm-shrinkwrap.json bypasses dependency protection
   - Scenario: Add only a valid root we:npm-shrinkwrap.json that changes dependency resolutions while remaining compatible with we:package.json. couldLetSomebodyIn({repo:'web-everything/web-everything',paths:['we:npm-shrinkwrap.json'],complete:true}) returns answer:false. With an otherwise clean accepted review, this permits the no-way-in exemption. However, the deploy workflow runs npm ci, which gives we:npm-shrinkwrap.json precedence over we:package-lock.json, changing installed and executed dependencies. This input should retain the red-team obligation just like we:package-lock.json.
   - Class: live-reproduced (basis: A read-only Node probe observed answer:false for we:npm-shrinkwrap.json and answer:true for we:package-lock.json. The deploy workflow's npm ci commands were inspected; no installation or deployment was performed.)
   - Also class: security-reachable-today
   - Security class: security-reachable-today
   - Claude's re-check: demonstrated break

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
