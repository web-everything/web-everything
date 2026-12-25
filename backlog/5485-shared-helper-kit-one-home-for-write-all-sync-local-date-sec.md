---
bornAs: xgwmxd4
kind: story
size: 5
parent: "5488"
status: closed
blockedBy: ["5482"]
scope: ["we:scripts/kit/**", "we:scripts/lib/write-all-sync.mjs", "we:scripts/lib/local-date.mjs", "we:scripts/lib/secret-scrub.mjs", "we:scripts/lib/under-test.mjs"]
dateOpened: "2026-10-08"
closedReason: obsolete
dateClosed: "2026-12-25"
tags: []
---

# Shared helper kit: one home for write-all-sync, local-date, secret-scrub, constellation-repos, under-test

About 650 lines of tiny helpers are imported by every group (write-all-sync has 19 importers). Move them into scripts/kit/ with forwarding files at the old paths, so the later package move has one shared kit (@longshore/kit) and the boundary count drops.

## Acceptance

- [A1] **Executable** — a unit test imports every helper from `scripts/kit/` and from its old path and gets the same function object.
- [A2] `scripts/kit/` imports nothing outside itself and Node built-ins.
- [A3] The boundary count drops for the "everyone to tiny helpers" edges and the allowlist is lowered to match.

## Non-goals

- [N1] Rewriting every importer now; old paths stay as forwarding files until the package move.

## Ready to start (2026-12-25)

- Gets: one home for the small helpers every group imports, so the standards package can take them without the delivery code.
- Files: we:scripts/kit/ (new), we:scripts/lib/write-all-sync.mjs, we:scripts/lib/local-date.mjs, we:scripts/lib/secret-scrub.mjs, we:scripts/lib/under-test.mjs
- Test: a unit test imports each helper from the new and old path and gets the same function; the kit imports only itself and Node built-ins; the boundary count drops.
- Waits for: 5482, and the same check on 5488.

## Closed (2026-12-25)

Standards decision D1 (2026-11-21) builds the engine new in Longshore's own repository, and the old delivery code here is frozen until it is deleted. This would rebuild code that is going away.
