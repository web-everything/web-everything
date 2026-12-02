---
bornAs: xh1pxjn
kind: story
size: 5
parent: "5488"
status: closed
closedReason: obsolete
dateClosed: "2026-12-01"
blockedBy: ["5494"]
scope: ["we:scripts/daemons/shadow-compare.mjs"]
dateOpened: "2026-10-08"
tags: []
---

# Dual-run build-dispatch, then the drain last, from the Longshore mirror in shadow

Finish the one-role-at-a-time switch-over: build-dispatch, then the drain (com.plateau.drain-daemon) last, each shadowed by a WE-clone twin with journals compared for three days.

## Acceptance

- [A1] **Executable** — shadow-compare shows three days of matching actions for build-dispatch, then for the drain.
- [A2] The drain flips last; one PR lands end to end through the drain running from the Longshore clone.

## Non-goals

- [N1] Making the Longshore repo writable (the flip).

Closed 2026-12-01: superseded by the ratified target direction (operator 07:19 ET) and decision:incubation-home option B (07:53 ET): no in-WE incubation or mirror; roles move onto the new kernel stage by stage (blueprint stage exits S4-S7). Operator may veto by reopening. The shadow/zero-diff soak lives on as exit:S5.1/S6.1; drain-last as S7.
