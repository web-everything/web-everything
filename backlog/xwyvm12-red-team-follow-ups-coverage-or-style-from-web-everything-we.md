---
kind: story
size: 2
status: open
scope: ["we:scripts/__tests__/deploy-security.test.mjs"]
dateOpened: "2026-12-25"
tags: []
---

# Red-team follow-ups [coverage-or-style] from web-everything/web-everything#7993 (head 480945399)

Filed mechanically by the red-team gate: the post-accept red team on web-everything/web-everything#7993 (reviewed head `480945399e2865fe20c42497e31f3ea9fe237e1e`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:scripts/__tests__/deploy-security.test.mjs:48` — (edge-case, degraded) The new diagnostic-redaction tests miss actual YAML syntax errors.
   - Scenario: Pass 'jobs: {made_up_password: hunter-made-up]' to refusal(). yaml.load throws before the guarded shape checks; refusal returns the parser message, including the offending source line and without we:made-up.yml. It should return a sanitized, file-named error. The new 'value cut short' fixture closes its array and is valid YAML, so it never exercises this path.
   - Class: coverage-or-style (basis: Source inspection shows parser exceptions are neither caught nor sanitized, despite the new no-file-content diagnostic claim. This is a regression-test gap; no production secret exposure is established. Runtime reproduction was unavailable because this checkout lacks js-yaml and Vitest dependencies.)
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
