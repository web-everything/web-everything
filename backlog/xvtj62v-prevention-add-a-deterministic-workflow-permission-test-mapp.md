---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:.github/workflows/publish-contracts.yml", "we:scripts/ci/__tests__/pnpm-workflows.test.mjs"]
dateOpened: "2026-12-31"
tags: []
---

# Prevention — Add a deterministic workflow permission test mapping the environment endpoint to actions: read, i… (from web-everything/web-everything#8288 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this PR's latest advisory review named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:.github/workflows/publish-contracts.yml:46` — Add a deterministic workflow permission test mapping the environment endpoint to actions: read, including a negative fixture that removes that permission.
2. `we:scripts/ci/__tests__/pnpm-workflows.test.mjs:97` — Turn the check into a real allow-list: in a job that packs, publishes or deploys, every `run` line, every `uses` and every `env` key must equal a listed value, with continued lines joined first, and anything unknown is a fault. Or require that each such job has a whole-shape entry, as SHAPE and DEPLOY_SHAPE are today. Add the nine forms above and the two-line forms as samples.
3. `we:scripts/ci/__tests__/pnpm-workflows.test.mjs` — Parse shell commands individually and apply the allowlist to each command, with a deterministic regression test covering compound commands.
4. `we:.github/workflows/publish-contracts.yml` — Require can_admins_bypass to be explicitly false and add regression cases for true and omitted values.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8288@2132ad208c5348167d242f8a3601284d8bd89c46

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
