---
kind: story
size: 2
status: open
scope: ["we:scripts/__tests__/deploy-security.test.mjs"]
dateOpened: "2026-12-25"
tags: []
---

# Red-team follow-ups [correctness-in-normal-use, coverage-or-style] from web-everything/web-everything#8004 (head 71e00535b)

Filed mechanically by the red-team gate: the post-accept red team on web-everything/web-everything#8004 (reviewed head `71e00535b0f77012a73bbd4b64d8061d93fd9ab4`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:scripts/__tests__/deploy-security.test.mjs:71` — (edge-case, degraded) Valid workflows named we:action.yml or we:action.yaml fail the pin gate
   - Scenario: Place a valid workflow at we:.github/workflows/action.yml with an on: push trigger and one job running echo ok. The scanner classifies it as action metadata solely by its basename, then throws 'we:.github/workflows/action.yml: 'runs' is not a map'. The identical content passes as we:check.yml. Workflow files should be scanned through jobs regardless of these valid filenames. we:action.yaml has the same failure.
   - Class: correctness-in-normal-use (basis: An in-memory probe exercised the actual scanner helpers: we:check.yml returned no refusals, while we:action.yml and we:action.yaml threw the stated error. The probe used JSON-valid YAML with JSON.parse substituted for unavailable js-yaml, isolating the filename dispatch. Full Vitest execution was unavailable because dependencies are absent.)
   - Also class: coverage-or-style
   - Claude's re-check: demonstrated break

## Acceptance

- [A1] **Executable** — TODO: a command that fails before this item lands and passes after.

Hint: a card that loosens a refusal needs two Must lines — what happens on error (refuse), and every input kind besides source code (docs, config, data) that the loosening must still treat cautiously.

Hint: For any receive or write endpoint, specify the body-size cap, rate limit, CSRF/origin check, and protection against abuse of state-resetting triggers; mirror each in the port test plan, or explain why it does not apply.

## Non-goals

- [N1] TODO: what this item deliberately does not do — or `n/a: <why>` when nothing is excluded.

## Edge cases this change must handle

One line per class: either the handling, or `n/a: <why>`.

1. **Untrusted text** — TODO: the handling, or n/a: <why>.
2. **Truncated reads** — TODO: the handling, or n/a: <why>.
3. **Shared state files** — TODO: the handling, or n/a: <why>.
4. **Fail closed** — TODO: the handling, or n/a: <why>.
5. **Identity scoping** — TODO: the handling, or n/a: <why>.
6. **State over time** — TODO: the handling, or n/a: <why>.
7. **Who wrote it** — TODO: the handling, or n/a: <why>.
