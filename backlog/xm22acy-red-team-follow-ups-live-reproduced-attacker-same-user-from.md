---
kind: story
size: 2
status: open
scope: ["we:src/plateau/engine/engine.mjs"]
dateOpened: "2026-12-24"
tags: []
---

# Red-team follow-ups [live-reproduced, attacker-same-user] from plateauapp/plateau-app#316 (head 35d140749)

Filed mechanically by the red-team gate: the post-accept red team on plateauapp/plateau-app#316 (reviewed head `35d140749ea84c63c4ec319190e346bec394d913`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:src/plateau/engine/engine.mjs:106` — (failing-input, degraded) Incomplete additional models pass validation and erase review work
   - Scenario: Clone the supplied reference, add models.custom = {speed: 1}, and set the reviewc stage's model to 'custom'. setReference accepts it despite the missing sonnet factor. For an account with one workstation and two subscription seats, route='fill' and waste=100, compute reports zero review minutes and 54.1696 changes/day. Supplying sonnet: 0 produces 13.9091 review minutes and 46.5272 changes/day. The missing factor creates NaN stage counts that are subsequently converted to zero. Validate every model's required fields and reject this reference without replacing the active one.
   - Class: live-reproduced (basis: Observed both outputs with otherwise identical inputs. Additional models are checked only for positive speed, while modelK unconditionally uses their sonnet field.)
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
