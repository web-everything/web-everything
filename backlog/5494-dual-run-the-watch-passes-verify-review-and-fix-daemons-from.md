---
bornAs: xmoufta
kind: story
size: 5
parent: "5488"
status: closed
closedReason: obsolete
dateClosed: "2026-12-01"
blockedBy: ["5493"]
scope: ["we:scripts/daemons/shadow-compare.mjs", "we:scripts/daemons/__tests__/shadow-compare.test.mjs"]
dateOpened: "2026-10-08"
tags: []
---

# Dual-run the watch passes, verify, review and fix daemons from the Longshore mirror in shadow

Point one daemon role at a time at a Longshore mirror clone, with a WE-clone twin in shadow, and compare their journals. Order: watch passes, verify, review, fix. Each role must match for three days before the next one flips.

## Acceptance

- [A1] **Executable** — the shadow-compare tool diffs two daemon journals for the same events and exits non-zero on any different action.
- [A2] For each of watch passes, verify, review and fix: three days of same actions on the same events, no lost lane, no double push. Evidence per role in the PR or card.
- [A3] Rollback is proven once: one plist re-pointed back to its WE clone.

## Non-goals

- [N1] Build-dispatch and the drain (next slice).

Closed 2026-12-01: superseded by the ratified target direction (operator 07:19 ET) and decision:incubation-home option B (07:53 ET): no in-WE incubation or mirror; roles move onto the new kernel stage by stage (blueprint stage exits S4-S7). Operator may veto by reopening. The shadow/zero-diff soak lives on as exit:S5.1/S6.1; drain-last as S7.
