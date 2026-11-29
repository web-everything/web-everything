---
bornAs: xr7f1a2
kind: story
size: 3
status: open
scope: ["we:scripts/lib/repo-scan-tests.mjs", "we:scripts/lib/__tests__/", "we:scripts/check-standards.mjs"]
dateOpened: "2026-11-29"
tags: [prevention]
---

# Require incident acceptance tests to load a checked-in incident fixture

Prevention owed by PR #7629's 2026-11-29 review, correctness finding 1. The integrated-7603 test originally used only read findings even though the incident also had judge and judgeSecurity findings. This repair adds a redacted projection of the supplied incident evidence; the general write-gate remains to build.

## Acceptance

- A write-gate rejects any test named `integrated-<incident>` that constructs its incident record inline instead of loading a checked-in fixture. Exercise both accepted fixture loading and rejected literals, including helpers hiding literal construction.
- Fixtures identify the source incident and redactions. Obtain actual record copies where available; explicitly mark projections when only an incident excerpt is available. Missing or unreadable fixtures fail closed.
- Register the gate's scanning tests for diff-selected verification, with a fixture demonstrating the former #7603 mismatch.

## Non-goals

- Do not require live production-store access during tests or check in private payloads.
