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

In `we:scripts/lib/policy-cascade.mjs`, `readPlatformPreferences` replaces the default file list when the environment supplies an override path. The resulting values enter the platform layer. Consequently an override containing `overlay.followTip: follow` can bypass the environment restriction on loosening `audited-only`, with no refusal line. The classification is in `we:scripts/lib/settings-safe-direction.mjs`; the existing daemon test deliberately accepts a preferences-file `follow`.

## Acceptance

- [A1] **Executable** — Add a named resolver test in `we:scripts/lib/__tests__/policy-cascade.test.mjs`: outside test mode, default files resolve `overlay.followTip` to `audited-only`, the environment selects a file containing `follow`, and the resolver either retains `audited-only` with a refusal or emits an explicit safety-loosening alert identifying the leaf, baseline, selected value and source. Silent `follow` fails the test. Exercise the real reader-to-resolver wiring with injected file reads.
- [A2] Apply the comparison to every classed safety leaf using the shared safe-direction rules. Name cases for tightening, equality, an unrelated preference, omitted leaves, and an incomparable value. Must fail-closed on missing, malformed or unreadable comparison evidence. Non-code inputs (docs, config, data) cannot authorize a safety loosening: apply the same comparison to configuration/data, and never treat documentation as override authority.
- [A3] Preserve isolated preference-file overrides in test runs and the normal default file cascade. Use the existing test-mode helper; name tests for both modes. Explicit tool-file choices remain governed by their existing policy.
- [A4] Run `npm run test:unit --` with the test file `we:scripts/lib/__tests__/policy-cascade.test.mjs` (strip the repo qualifier in argv) and record the red/green result for A1 and the alert/refusal output. A standalone classifier test does not discharge the resolver guarantee.

## Non-goals

- [N1] Do not remove intentional tool-file policy choices or redesign the operator override store. This item concerns environment-selected platform files.
- [N2] Do not change the overlay fixture migration or require a standing test for its one-time assertion inventory.

## Edge cases this change must handle

- **Untrusted text / normalization** — Paths and JSON values are data; reuse existing JSON parsing, unsafe-key filtering and safety comparisons. Do not normalize enum values into acceptance.
- **Truncated reads / resource bounds** — Incomplete or unreadable comparison evidence must produce a named failure rather than a safe verdict; reuse reader error handling.
- **Shared state / state over time** — Compare the baseline and override for the same resolution. An override path or file content change must not reuse a stale safe comparison.
- **Identity / trust boundary** — An environment-selected file is still environment-controlled. Report its provenance instead of treating its platform-layer label as permission to loosen.
- **Recovery** — With no override, resolve the normal default files; a failed override read must not silently establish that a loosening was safe.
