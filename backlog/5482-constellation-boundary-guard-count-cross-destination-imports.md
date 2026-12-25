---
bornAs: x3xrhfl
kind: story
size: 3
parent: "5488"
status: open
blockedBy: ["5481"]
scope: ["we:scripts/check-standards-rules.mjs", "we:scripts/check-standards.mjs", "we:scripts/lib/constellation-boundary.mjs", "we:scripts/lib/__tests__/constellation-boundary.test.mjs", "we:config/constellation-boundary-allowlist.json"]
dateOpened: "2026-10-08"
tags: []
---

# Constellation boundary guard: count cross-destination imports, can only go down

Add a check:standards rule that reads the ownership map and counts import edges that cross destination groups (about 200 today). The count is a ratchet: it may only go down, and a new cross edge fails the gate. No file moves.

## Acceptance

- [A1] **Executable** — `npm run check:standards` fails on a scratch file that adds a new import from a `standard-def` path into a `longshore` path, and passes when the import is removed.
- [A2] The rule reports today's cross-group edge count per pair (standard to core, core to standard, core to Plateau, and so on); the allowlist holds exactly today's edges and a test proves the count can only go down.
- [A3] Test files are counted apart and never block.

## Non-goals

- [N1] Cutting any edge; the tangle-cut slices do that.

## Ready to start (2026-12-25)

- Gets: the count of imports that cross the planned homes can only go down, so the future standards package stops getting more tangled. This is what 5489 and 5485 wait for.
- Files: we:scripts/lib/constellation-boundary.mjs (new), we:scripts/lib/__tests__/constellation-boundary.test.mjs (new), we:config/constellation-boundary-allowlist.json (new), we:scripts/check-standards-rules.mjs, we:scripts/check-standards.mjs
- Test: npm run check:standards fails on a scratch import from a standard path into a delivery path and passes without it; a test shows the count can only go down.
- Waits for: a yes that the split epic 5488 still stands (the backlog sweep lists it as overtaken). Its own blocker 5481 is resolved.

## Stays open (2026-12-25)

The split route changed (standards decision D1) and the old delivery code is frozen. Closing this was proposed, but nothing else refuses a new import from standards code into delivery code, so the card stays until that code is deleted or the check is replaced.
