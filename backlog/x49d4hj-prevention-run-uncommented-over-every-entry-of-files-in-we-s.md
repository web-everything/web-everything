---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/__tests__/deploy-security.test.mjs", "we:scripts/lib/repo-scan-tests.mjs", "we:scripts/lib/__tests__/repo-scan-tests.test.mjs"]
dateOpened: "2026-12-25"
tags: []
---

# Prevention — Run uncommented over every entry of FILES in we:scripts/__tests__/deploy-security.test.mjs, and a… (from web-everything/web-everything#8004 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/__tests__/deploy-security.test.mjs:209` — Run `uncommented` over every entry of FILES in we:scripts/__tests__/deploy-security.test.mjs, and add the release comments to the two ids in we:drain-verdict.yml.
2. `we:scripts/__tests__/deploy-security.test.mjs:165` — In the same test, compare FILES with a plain listing of .github/workflows, and add a sample tree in which 'we:../outside/action.yml' exists and must still be refused.
3. `we:scripts/lib/repo-scan-tests.mjs:69` — Have we:repo-scan-tests.test.mjs require a sample path for each entry that its `matches` must accept, for example we:.github/workflows/ci.yml for this one.
4. `we:scripts/__tests__/deploy-security.test.mjs` — Extend the existing deterministic release-comment test across all discovered workflow files and add a fixture asserting that an uncommented pin is reported.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8004@71e00535b0f77012a73bbd4b64d8061d93fd9ab4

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
