---
bornAs: x3xrhfl
kind: story
size: 3
parent: "5488"
status: resolved
blockedBy: ["5481"]
scope: ["we:scripts/check-standards-rules.mjs", "we:scripts/check-standards.mjs", "we:scripts/lib/constellation-boundary.mjs", "we:scripts/lib/__tests__/constellation-boundary.test.mjs", "we:config/constellation-boundary-allowlist.json"]
dateOpened: "2026-10-08"
dateResolved: "2026-12-25"
graduatedTo: none
tags: []
---

# Constellation boundary guard: count cross-destination imports, can only go down

Add a check:standards rule that reads the ownership map and counts import edges that cross destination groups (about 200 today). In a blocked pair (see [A2]) the count may only go down, and a new cross edge fails the gate. No file moves.

## Acceptance

- [A1] **Executable** — `npm run check:standards` fails on a scratch file that adds a new import from a `standard-def` path into a `longshore` path, and passes when the import is removed.
- [A2] The rule reports today's cross-group edge count per pair (standard to core, core to standard, core to Plateau, and so on); for each blocked pair the allowlist holds exactly today's edges and a test proves the count can only go down. Blocked is `standard-def` into `longshore` only; the other pairs are counted and may still grow.
  - Narrowed on 2026-12-25; before, this asked for every pair. The aim is that a standard's definition does not come to depend on delivery code. An exact list for every pair would also have failed ordinary work: 14 times in 28 days (13 new imports, 1 removed), all in pairs that do not touch a definition.
- [A3] Test files are counted apart and never block.

## Non-goals

- [N1] Cutting any edge; the tangle-cut slices do that.

## Ready to start (2026-12-25)

- Gets: in the blocked pair (see [A2]) the count of imports that cross the planned homes can only go down, so the future standards package stops getting more tangled. This is what 5489 and 5485 wait for.
- Files: we:scripts/lib/constellation-boundary.mjs (new), we:scripts/lib/__tests__/constellation-boundary.test.mjs (new), we:config/constellation-boundary-allowlist.json (new), we:scripts/check-standards-rules.mjs, we:scripts/check-standards.mjs
- Test: npm run check:standards fails on a scratch import from a standard path into a delivery path and passes without it; a test shows the count can only go down in the blocked pair.
- Waits for: a yes that the split epic 5488 still stands (the backlog sweep lists it as overtaken). Its own blocker 5481 is resolved.

## Delivered (2026-12-25)

The check is built: rule 20 of `npm run check:standards`, in we:scripts/lib/constellation-boundary.mjs. It refuses a new import from a standard's definition (`standard-def`, JS and TS files) into delivery code (`longshore`), which nothing else does. That was the reason to keep this card open when the split route changed (standards decision D1). The check stays until the delivery code is deleted or the check is replaced. The head of the module lists the import forms that it cannot see.

All tests are in we:scripts/lib/__tests__/constellation-boundary.test.mjs.

- [A1] Done. Tests: "refuses a new import with its file, line and what to do" and "fails on a scratch file with a planted import, committed or not, and passes when the import is removed".
- [A2] Done, as narrowed above. Every run prints today's count for every pair. The blocked pair has no imports today, so its list is empty. To block another pair, name it in we:config/constellation-boundary-allowlist.json with its imports of that day, and adjust the test that expects this one pair. Tests: the five marked [A2]; "refuses an import that arrives together with its entry" shows that the list can only shrink.
- [A3] Done. Test files are counted apart and never block, unless other code imports them. Tests: the three marked [A3].

Two points from the audit are in as well: a run limited to the imported file, the ownership map or the list fails too ("fails a run that is limited to the importing file, the imported file, the ownership map or the list"), and an untracked file with two homes fails if it imports a file here or is imported ("refuses an untracked file with two homes, as the importing and as the imported file").
