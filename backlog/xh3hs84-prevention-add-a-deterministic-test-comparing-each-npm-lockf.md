---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/pnpm-install.test.mjs", "we:pnpm-workspace.yaml", "we:packages/dev-browser/scripts/fetch-electron.mjs", "we:packages/dev-browser/scripts/__tests__/fetch-electron.test.mjs"]
dateOpened: "2026-12-30"
tags: []
---

# Prevention — Add a deterministic test comparing each npm lockfile workspace's dependency requests with its we:package.… (from plateauapp/plateau-app#405 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this PR's latest advisory review named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/pnpm-install.test.mjs:29` — Add a deterministic test comparing each npm lockfile workspace's dependency requests with its we:package.json, including a fixture that changes a request without changing the package inventory; this guard remains to be filed.
2. `we:pnpm-workspace.yaml:9` — In we:scripts/pnpm-install.test.mjs, add a test over all workflow jobs that no step whose YAML mentions `secrets` has a run line with `pnpm (add|install|i|dlx|update)`, `pnpx` or `pnx`. Also allow `pnpm add` only as the exact INSTALL_WRANGLER line.
3. `we:packages/dev-browser/scripts/fetch-electron.mjs:3` — Add an offline integration test using the locked Electron installer and a controlled download fixture with an incorrect checksum.

Idempotency key (do not edit): approval-prevention-key:plateauapp/plateau-app#405@45726884ff961dbd801e877fba501bac2585ee7f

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
