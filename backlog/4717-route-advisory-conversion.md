---
bornAs: x48cop2
kind: story
status: closed
closedReason: wont-do
dateClosed: "2026-12-24"
size: 3
parent: "4733"
scope: ["we:scripts/conveyor/convert-advisory-dispatch.mjs"]
dateOpened: "2026-09-30"
tags: [routing, dispatch]
---

# Route advisory conversion judge settings explicitly

The bounded conversion judge calls judgeSpawn directly with its own low-care settings. Add a dedicated policy operation and record its resolved effort without widening its approval authority.

## Done when

- Use we:scripts/lib/dispatch-routing-policy.json and we:scripts/lib/dispatch-routing-policy-io.mjs for the launch decision, or encode and validate its native-only authority constraint explicitly.
- Persist the chosen provider, model and effort; pass supported effort explicitly to the CLI.
- Test launch argv, unknown effort, critical scope and unavailable/quota-held provider behavior. Do not retry an indeterminate launch.

## Follow-ups

The 2026-09-30 launch audit deferred this adapter so repair routing could ship as one reviewable change. Prove its own lifecycle in a bounded dry run before widening defaults; preserve all existing guards.

## Closed 2026-12-24 (backlog review)

New routing feature for a frozen dispatcher.
