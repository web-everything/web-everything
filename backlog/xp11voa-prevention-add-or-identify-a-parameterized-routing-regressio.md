---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:packages/tooling/src/technical-configurator/compat.ts", "we:src/development-guide/learn-pathway.ts", "we:packages/tooling/src/technical-configurator/__tests__/compat.test.mjs", "we:src/development-guide/__tests__/learn-pathway.test.mjs"]
dateOpened: "2026-12-24"
tags: []
---

# Prevention — Add or identify a parameterized routing regression test covering all three legacy addresses and run it in… (from plateauapp/plateau-app#314 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this PR's latest advisory review named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `(no file cited)` — Add or identify a parameterized routing regression test covering all three legacy addresses and run it in CI.
2. `(no file cited)` — Add a deterministic PR validation gate requiring each retained-behavior guarantee to reference a repository-qualified test file and named case with its observable assertion.
3. `we:packages/tooling/src/technical-configurator/compat.ts` — For any PR that deletes files, require a full `vitest run` plus `tsc --noEmit` across all workspaces as a required check (or a check:standards rule that fails when any source file imports a path that doesn't exist). That way 'nothing imports it' is tested mechanically instead of claimed in prose.
4. `we:src/development-guide/learn-pathway.ts:5` — Add a cheap lint (e.g. part of check:standards) that flags comments or config entries naming a removed route or module path (such as 'technical-configurator/configurator', 'project-config-discovery', 'design-system-creator') once those paths no longer exist. Failing that, a deletion-PR review lens that greps for the removed tool names.

Idempotency key (do not edit): approval-prevention-key:plateauapp/plateau-app#314@908283e4fe9b38b429c71ac76140e6c6b56feae2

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
