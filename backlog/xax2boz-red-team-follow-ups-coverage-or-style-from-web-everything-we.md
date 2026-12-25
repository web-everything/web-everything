---
kind: story
size: 2
status: open
scope: ["we:scripts/__tests__/deploy-security.test.mjs"]
dateOpened: "2026-12-25"
tags: []
---

# Red-team follow-ups [coverage-or-style] from web-everything/web-everything#8019 (head 53d5c66c3)

Filed mechanically by the red-team gate: the post-accept red team on web-everything/web-everything#8019 (reviewed head `53d5c66c31aade482fd2aa477d030bf069840294`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:scripts/__tests__/deploy-security.test.mjs:289` — (edge-case, degraded) The secret scanner mistakes expression literals and unrelated properties for secret accesses.
   - Scenario: Add a step environment value MESSAGE: ${{ 'secrets.DOCUMENTATION_EXAMPLE' }} to we:deploy.yml. The expression evaluates to literal text, but secretsIn reports DOCUMENTATION_EXAMPLE and rightsDiff rejects the workflow. Likewise, ${{ github.event.inputs.secrets }} produces an unexpected '?' entry. Both should leave the secret inventory unchanged. Recognize accesses to the secrets context while excluding quoted literals and properties of other contexts.
   - Class: coverage-or-style (basis: A read-only VM probe of the checked-in helpers produced an empty baseline rightsDiff, then nonempty differences for both inputs. JSON-form YAML with JSON.parse substituted for the unavailable js-yaml dependency was used; Vitest was not run. This demonstrates false rejection by the regression gate, without demonstrating production secret exposure.)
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
