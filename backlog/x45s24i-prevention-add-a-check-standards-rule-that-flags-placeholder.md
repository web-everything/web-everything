---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:backlog/4341-wip-reads-the-conveyor-queue-from-the-old-in-checkout-locati.md", "we:scripts/lib/__tests__/github-app-auth-env.test.mjs", "we:backlog/3979-github-app-installation-missing-perms-repos-app-auth-never-a.md", "we:backlog/4183-make-host-state-leaking-tests-hermetic-home-settings-file-gh.md"]
dateOpened: "2026-11-30"
tags: []
---

# Prevention — Add a check:standards rule that flags placeholder hosts (example.*, ...) inside a card's verifica… (from web-everything/web-everything#7720 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:backlog/4341-wip-reads-the-conveyor-queue-from-the-old-in-checkout-locati.md:94` — Add a check:standards rule that flags placeholder hosts (example.*, <...>) inside a card's verification or Executable steps unless they are parameterised by an env var such as "${WIP_PAGE_URL:?}". The rule would push scrubs toward a host-resolved name, the pattern the 4183 change already uses.
2. `we:scripts/lib/__tests__/github-app-auth-env.test.mjs:101` — Add a lint that refuses `we:` (or any `<repo>:`) prefixes inside backticked shell commands in a card's Executable acceptance lines, or extend this test to assert that each argument after `vitest run` exists as a file relative to the repo root.
3. `we:backlog/3979-github-app-installation-missing-perms-repos-app-auth-never-a.md:13` — Add a deterministic `check:standards` denylist lint for known deployed identifiers (operator account ID, App IDs, installation IDs, the personal workers.dev subdomain), ratcheted like we:host-path-baseline.json, so leftovers fail CI instead of depending on reviewers.
4. `we:scripts/lib/__tests__/github-app-auth-env.test.mjs:32` — Use the same identifier denylist lint proposed for the 3979 finding, and also change `CONFIGURED_ENV` to obviously synthetic values (e.g. '1000001') so fixtures never carry deployed IDs.
5. `we:backlog/4183-make-host-state-leaking-tests-hermetic-home-settings-file-gh.md:20` — Keep synthetic examples self-contained and gate executable examples with a clean-environment smoke test that reaches a stub runner without externally supplied fixture variables.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#7720@64d054c0ab065b7163e2abc4ad23d0e6dbfddd0d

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
