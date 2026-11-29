---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/lib/policy-cascade.mjs", "we:scripts/lib/__tests__/policy-cascade.test.mjs"]
dateOpened: "2026-11-28"
tags: [security, prevention]
---

# Detect safety loosening through the platform-preferences environment override

Outside test runs, refuse or alert when `WE_PLATFORM_PREFERENCES_FILE` selects preferences that loosen a classed safety leaf relative to the default preference files. Cover the resolver path with a named regression test so selecting a file cannot silently bypass environment safety rules.

## Source and current behavior

Filed for PR #7603, review `security/security-env-bypass` (2026-11-29T04:15:39Z, reviewed head `697e72ef984b0095bb61281444cef4428a6f5b6d`). This card records the owed prevention; it does not implement it.

In `we:scripts/lib/policy-cascade.mjs`, `readPlatformPreferences` replaces the default file list when the environment supplies an override path. PR #7603 now protects `overlay.followTip` separately: fixed repo/account files authorize `follow`, and explicit-selector or HOME-selected `audited-only` can tighten it. The named `real overlay resolver and audited-tip gate reject selector redirection` regression in `we:scripts/lib/__tests__/settings-safe-direction.test.mjs` confirms that selector-only `follow` cannot bypass this gate. The remaining work is comparison for other classed safety leaves and an explicit refusal/alert when a selected loosening is dropped; the overlay reader currently drops that value without a refusal line. Classification lives in `we:scripts/lib/settings-safe-direction.mjs`.

## Acceptance

- [A1] **Executable** — Add a named resolver test in `we:scripts/lib/__tests__/policy-cascade.test.mjs`: outside test mode, default files resolve `overlay.followTip` to `audited-only`, the environment selects a file containing `follow`, and the resolver either retains `audited-only` with a refusal or emits an explicit safety-loosening alert identifying the leaf, baseline, selected value and source. Silent `follow` fails the test. Exercise the real reader-to-resolver wiring with injected file reads.
- [A2] Apply the comparison to every classed safety leaf using the shared safe-direction rules. Name cases for tightening, equality, an unrelated preference, omitted leaves, and an incomparable value. Must fail-closed on missing, malformed or unreadable comparison evidence. Non-code inputs (docs, config, data) cannot authorize a safety loosening: apply the same comparison to configuration/data, and never treat documentation as override authority.
- [A3] Preserve isolated preference-file overrides in test runs and the normal default file cascade. Use the existing test-mode helper; name tests for both modes. Preserve the existing overlay trust boundary even with test flags: fixtures requiring trusted `follow` must inject trusted-file IO, rather than gain authority from an environment selector. Explicit tool-file choices remain governed by their existing policy.
- [A4] Run `npm run test:unit --` with the test file `we:scripts/lib/__tests__/policy-cascade.test.mjs` (strip the repo qualifier in argv) and record the red/green result for A1 and the alert/refusal output. A standalone classifier test does not discharge the resolver guarantee.

## Planned Acceptance-to-test manifest

These are planned cases, not implemented tests. Every case belongs in `we:scripts/lib/__tests__/policy-cascade.test.mjs` and exercises the reader-to-resolver path with injected IO.

| Item | Planned case name | Observable assertions |
| --- | --- | --- |
| A1 | `reports environment-selected safety loosening` | Selected overlay `follow` retains trusted `audited-only` and emits a refusal/alert naming the leaf, baseline, requested value and selected path/source. Repeat for an unprotected classed leaf so overlay-only protection cannot satisfy the test. |
| A2 | `compares every safety leaf and rejects unavailable evidence` | Enumerate every safety-classified leaf from the shared classification registry; parameterize tightening, equality, loosening, omitted leaves, unrelated preferences and incomparable values per direction. Tightening/equality pass, loosening/incomparable values refuse with provenance, omissions retain the baseline, unrelated preferences retain normal behavior. Missing, malformed, non-object, truncated and EACCES baseline evidence each produce an explicit failure and never a safe verdict. Config/data inputs get the same comparison; documentation grants no authority. |
| A3 | `preserves test overrides and the default cascade` | Isolated test-mode fixtures retain non-protected overrides; selector/test flags never authorize overlay `follow`, while injected trusted-file IO can. Without a selector, assert legacy → canonical → account precedence, preservation of sibling leaves and source labels. Existing tool choices keep their existing policy. |
| A4 | `records resolver refusal provenance` | Capture the real A1 resolver output and assert the complete refusal/alert fields; record the scoped command, red/green outcomes and evidence locations for A1–A3. Classifier-only output cannot satisfy the receipt. |

Owed prevention (card #6752): a deterministic card-validation gate must require a machine-validated Acceptance-to-test manifest with repository-qualified files, concrete planned cases and observable assertions for every executable behavioral guarantee, including every classed leaf and unavailable-evidence variant. Recheck cards filed in a PR against its final head so their premise reflects protections already shipped in the same diff.

## Non-goals

- [N1] Do not remove intentional tool-file policy choices or redesign the operator override store. This item concerns environment-selected platform files.
- [N2] Do not change the overlay fixture migration or require a standing test for its one-time assertion inventory.

## Edge cases this change must handle

- **Untrusted text / normalization** — Paths and JSON values are data; reuse existing JSON parsing, unsafe-key filtering and safety comparisons. Do not normalize enum values into acceptance.
- **Truncated reads / resource bounds** — Incomplete or unreadable comparison evidence must produce a named failure rather than a safe verdict; reuse reader error handling.
- **Shared state / state over time** — Compare the baseline and override for the same resolution. An override path or file content change must not reuse a stale safe comparison.
- **Identity / trust boundary** — An environment-selected file is still environment-controlled. Report its provenance instead of treating its platform-layer label as permission to loosen.
- **Recovery** — With no override, resolve the normal default files; a failed override read must not silently establish that a loosening was safe.
