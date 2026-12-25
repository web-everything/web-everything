---
kind: story
size: 2
status: open
scope: ["we:src/plateau/view-docs/totals.ts"]
dateOpened: "2026-12-25"
tags: []
---

# Red-team follow-ups [live-reproduced, attacker-same-user] from plateauapp/plateau-app#344 (head c38ce4a73)

Filed mechanically by the red-team gate: the post-accept red team on plateauapp/plateau-app#344 (reviewed head `c38ce4a73f21471b1cb11cc403ea670c1ca67514`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:src/plateau/view-docs/totals.ts:79` — (edge-case, degraded) Partial shares can become null for finite numeric parts
   - Scenario: Declare /total as a share of /a over parts /a, /b and /c. Bind /total directly, supply a:1, b:1, c:1e-310, total:0.5, and redact /b. The shown share should round to 1 with partial metadata. Instead, converting the scaled numerator and denominator separately to Number produces Infinity divided by Infinity; marker serialization turns the resulting NaN into null. Expansion returns a partial cell with value:null.
   - Class: live-reproduced (basis: A read-only Node probe observed value:null with partial:true and parts shown:2, of:3 for this exact input.)
   - Also class: attacker-same-user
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
