---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/pnpm-setup.test.mjs", "we:.github/workflows/deploy.yml", "we:scripts/deploy-split.test.mjs"]
dateOpened: "2026-12-31"
tags: []
---

# Prevention — Parameterize the named test over supported filenames and assert that an endlessly growing file reads exac… (from plateauapp/plateau-app#424 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this PR's latest advisory review named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/pnpm-setup.test.mjs:242` — Parameterize the named test over supported filenames and assert that an endlessly growing file reads exactly its configured limit plus one byte before rejection.
2. `we:.github/workflows/deploy.yml:270` — In we:scripts/deploy-split.test.mjs, compare the whole `run` text of the TAKE step with toBe, and add a refused example that moves the raw hand-over.
3. `we:scripts/deploy-split.test.mjs:30` — Assert `deploy.permissions` toEqual({ actions: 'read', contents: 'read' }) and the workflow-level permissions in check(), with a refused example that widens them.
4. `we:scripts/deploy-split.test.mjs:34` — Pin the deploy job's steps before the deploy as an exact list (name and full run text), as we:pin-on-main.test.mjs already does for the pin steps.
5. `we:.github/workflows/deploy.yml:278` — Have admit also output whether it was admitted by break glass, and have the deploy job refuse when that is true and run_attempt is above 1. Add a test that runs the tip step with those values.
6. `we:scripts/pnpm-setup.test.mjs` — Make the named test assert that cumulative bytes requested and returned never exceed the configured limit plus one, and assert that the endless reader reaches exactly that boundary before refusal.

Idempotency key (do not edit): approval-prevention-key:plateauapp/plateau-app#424@d0aea9bf93eaa5103f948ef054a0f2fb5d87b6b5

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
