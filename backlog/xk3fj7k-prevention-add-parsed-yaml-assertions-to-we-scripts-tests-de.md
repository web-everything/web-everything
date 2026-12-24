---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:.github/workflows/deploy.yml", "we:scripts/__tests__/deploy-security.test.mjs"]
dateOpened: "2026-12-24"
tags: []
---

# Prevention — Add parsed-YAML assertions to we:scripts/__tests__/deploy-security.test.mjs that jobs.deploy.envi… (from web-everything/web-everything#7969 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:.github/workflows/deploy.yml:102` — Add parsed-YAML assertions to we:scripts/__tests__/deploy-security.test.mjs that `jobs.deploy.environment` is `production` and that the dispatch branch of the job `if` requires refs/heads/main. Card 3810 already lists these tests as left to do.
2. `we:.github/workflows/deploy.yml:101` — Add assertions to we:scripts/__tests__/deploy-security.test.mjs on the job `if` predicates (event is push, head repository equals this one) and on the WE checkout `ref`. Card 3810 already lists the admission-check tests as left to do.
3. `we:scripts/__tests__/deploy-security.test.mjs:19` — Add a small check, run when we:.github/workflows/deploy.yml changes, that resolves each `# vX.Y.Z` tag with `git ls-remote` on the action's repository and compares it with the pinned id. It fits the card's existing follow-up on automated pin maintenance.
4. `we:scripts/__tests__/deploy-security.test.mjs:24` — Add a deterministic negative-fixture test covering flow mappings and quoted uses keys, and ensure every parsed action reference is checked for its release annotation.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#7969@243afbefbe5fad9a3521c5d2e5a61d6f1e3604b6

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
