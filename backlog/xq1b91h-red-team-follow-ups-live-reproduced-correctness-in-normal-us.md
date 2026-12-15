---
kind: story
size: 2
status: open
scope: ["we:scripts/operations/gate-ledger-window.mjs", "we:scripts/lib/daemon-host-owner-cache.mjs"]
dateOpened: "2026-12-15"
tags: []
---

# Red-team follow-ups [live-reproduced, correctness-in-normal-use, theoretical-race] from web-everything/web-everything#7865 (head 2173cac72)

Filed mechanically by the red-team gate: the post-accept red team on web-everything/web-everything#7865 (reviewed head `2173cac72161f66dd95e7c82f14da391b1b17121`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:scripts/operations/gate-ledger-window.mjs:51` — (failing-input, degraded) Real rotation markers incorrectly fail healthy ledger windows
   - Scenario: Include an in-window marker produced by rotateGhCallLogIfLarge: outcome='log_rotated', with no caller. With complete coverage and one successful target call, checkWindow returns code 1, reason='uncallered-record'. The exemption checks event, but the production writer uses outcome. Legitimate rotation markers should be exempted so this healthy window passes.
   - Class: live-reproduced (basis: Executed checkWindow with an in-memory filesystem containing the production marker shape. Observed coverage=true, calls=1, notOk=0, unparsed=0, but uncallered=1 and code=1.)
   - Also class: correctness-in-normal-use
   - Claude's re-check: demonstrated break
2. `we:scripts/lib/daemon-host-owner-cache.mjs:170` — (edge-case, degraded) A future reservation timestamp exhausts recovery without contacting GitHub
   - Scenario: A leader reserves gen-80000000-1.lock at wall time 80000000*22000+21000 and dies before publication. Roll the wall clock back 21 seconds within the same generation window, then poll through a new cache reader. The stale-lock wait becomes 37 seconds, exceeding the 31-second resolve deadline. The gate returns standby/owner-unreadable without attempting the healthy API and revokes its daemon. Future lock timestamps should trigger live fallback, as future published evidence already does.
   - Class: live-reproduced (basis: Executed the real cache, GitHub ownership source and resolveHostRole with an in-memory abandoned lock and advancing virtual clocks. A healthy API fixture naming this host received zero calls; resolution returned standby/owner-unreadable after 31000 ms. No concurrent interleaving was required.)
   - Also class: theoretical-race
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
