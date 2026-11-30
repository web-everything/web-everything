---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/lib/daemon-rebuild/audited-tip.mjs", "we:scripts/operations/prototype-load-io.mjs", "we:scripts/operations/ruled-weakened-store.mjs"]
dateOpened: "2026-11-29"
tags: [security, prevention]
---

# Inventory environment inputs to safety-gate evidence

PR #7603's security/env-bypass prevention requires an inventory of environment inputs to safety gates. The repair removes `WE_FIX_READY_PATH` from the audited-tip reader altogether, including under test flags, and expands its trusted evidence path using the account database. Fixtures inject the trusted settings read explicitly. The named `audited-tip provenance` tests in `we:scripts/lib/__tests__/audited-tip-env-evidence.test.mjs` defend that boundary.

## Remaining scope

Inventory other environment inputs instead of treating the follow-tip preference's safety classification as a guarantee about every audit input. In particular, `makeAuditedTipGate` still passes environment-selected platform waiver preferences to `loadRuledWeakened`; the shared waiver store and withdrawal log use `HOME`. These paths cannot supply a missing trusted ready record after this repair, but can affect admission of an existing WEAKENED record. The prototype loader's separate ready-record IO must be included in the inventory. Record the authority of each input and harden paths that can loosen a safety decision.

## Acceptance

- [A1] Inventory each environment input, its resolver, its callers, and its ability to loosen admission. Include `WE_FIX_READY_PATH`, `WE_PLATFORM_PREFERENCES_FILE`, `HOME`, test flags, waiver records and withdrawal logs. Record which protections already ship.
- [A2] Add named gate tests for each inventoried loosening path, using exact-SHA trusted ready records and hostile alternative waiver/withdrawal evidence. Unknown or unreadable authority must not authorize a tip.
- [A3] Require an invalid-higher-layer reader-to-resolver test for every safety-classed leaf. Include malformed scalar, object, array, null and omitted values, plus invalid structural prefixes: null, scalar and array parent containers and file roots above a trusted permissive value. Omission alone must preserve legitimate inheritance; invalid prefixes must produce a safe result and a diagnostic.

## Planned Acceptance-to-test manifest

| Item | Planned test file and name | Observable assertions |
| --- | --- | --- |
| A1 | `we:scripts/lib/__tests__/audited-tip-env-evidence.test.mjs`: `safety evidence environment inventory covers every gate read` | Every environment read in audited-tip and its evidence readers has an authority classification and a named behavioral test. New reads without coverage fail. |
| A2 | `we:scripts/lib/__tests__/daemon-rebuild-audited-tip.test.mjs`: `environment-selected waivers cannot authorize trusted WEAKENED evidence` | Forged platform/store entries and hidden withdrawals cannot authorize an exact-SHA WEAKENED ready record; trusted waivers still work. Include missing, malformed and unreadable stores. |
| A3 | `we:scripts/lib/__tests__/settings-safe-direction.test.mjs`: `every safety leaf rejects invalid higher file layers` | Enumerate the safety registry; drive each real leaf reader, assert the safe value and diagnostic for invalid leaves, parent containers and file roots, and assert inheritance only for truly absent leaves. The overlay-specific structural matrix and environment-null table are partial guards, not this full registry-wide file-layer guarantee. |

PR #7603's structural-prefix repair adds `invalid higher account %s container forces audited-only: %j` and `real overlay resolver and audited-tip gate reject invalid account ...` in `we:scripts/lib/__tests__/settings-safe-direction.test.mjs`. These cover null, string, number, boolean and array roots/overlay containers above trusted `follow`, with diagnostics and active unaudited-tip refusal. The same file's `real overlay resolver and audited-tip gate failed account lookup never authorizes HOME follow` pins the failed-account-database fallback. These tests do not claim the A1/A2 waiver-store work or the full A3 registry inventory is complete.

## Non-goals

- Do not remove deliberate trusted tool or account preferences.
- Do not treat the completed ready-path fix as deferred work or expand this repair into a waiver-store redesign.
