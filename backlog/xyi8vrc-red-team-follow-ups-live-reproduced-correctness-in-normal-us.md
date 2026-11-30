---
kind: story
size: 2
status: open
scope: ["we:scripts/lib/overlay-audit-evidence.mjs"]
dateOpened: "2026-11-30"
tags: []
---

# Red-team follow-ups [live-reproduced, correctness-in-normal-use] from web-everything/web-everything#7515 (head 14684000a)

Filed mechanically by the red-team gate: the post-accept red team on web-everything/web-everything#7515 (reviewed head `14684000a814f24f41f22883a6ea7cb551633cf8`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:scripts/lib/overlay-audit-evidence.mjs:80` — (failing-input, degraded) Existing checked-in settings waivers are rejected by the new admission gate
   - Scenario: Use the existing we:prototype-load.json waiver for lane/redteam-check-run at dc7a0efb1c64862460b26d141815dbaf84c55d36, with a current-question WEAKENED audit containing its matching findings and a covered base. readyEvidence accepts this waiver, but auditEvidenceFor rejects it because the checked-in entry lacks actor, quote and at. Previously supported operator waivers need migration or compatible handling before enforcing these additional fields.
   - Class: live-reproduced (basis: A read-only Node probe loaded the actual checked-in waiver and called both exported evaluators with matching in-memory audit evidence. Upstream readiness returned true; downstream admission returned ok:false, kind:weakened.)
   - Also class: correctness-in-normal-use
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
