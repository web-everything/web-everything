---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/lib/__tests__/constellation-boundary.test.mjs", "we:scripts/lib/constellation-boundary.mjs", "we:config/constellation-boundary-allowlist.json"]
dateOpened: "2026-12-25"
tags: []
---

# Prevention — Add a deterministic Vitest fixture with divergent history and a committed import-plus-entry chang… (from web-everything/web-everything#8046 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/lib/__tests__/constellation-boundary.test.mjs` — Add a deterministic Vitest fixture with divergent history and a committed import-plus-entry change; invoke scanConstellationBoundary without options and assert constellation-boundary-grew.
2. `we:scripts/lib/constellation-boundary.mjs:15` — Add a table-driven Vitest case for comments and string contents that asserts both the collected cross-home edge and constellation-boundary-new.
3. `we:scripts/lib/constellation-boundary.mjs:236` — Add an [A2] test in the throwaway repository with one import in a pair that is only counted. Assert the exact `counts`, the 'Counted only: longshore -> plateau 1' text, and that we:check-standards.mjs puts both in its text and JSON output. For the class, add a gate that requires each [A<n>] clause of a card to map to a named test.
4. `we:config/constellation-boundary-allowlist.json:4` — Amend [A2] on the card to name the blocked pair only, or file a card that adds the other pairs to the allowlist with today's imports. For the class, a gate at card close could require each acceptance clause to be met by a named test or amended.
5. `we:scripts/lib/constellation-boundary.mjs:15` — Add a parameterized regression test asserting the resulting edge and boundary finding for import-looking comments and strings.
6. `we:scripts/lib/__tests__/constellation-boundary.test.mjs:248` — Add a named test in we:web-everything/scripts/lib/__tests__/constellation-boundary.test.mjs, 'compares the default allowlist against the divergent branch merge base': advance main with an allowlist entry, add that entry and import on the divergent branch, invoke scanConstellationBoundary(root) without options, and assert constellation-boundary-grew.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8046@5465608829c859918a12dcdb860cb1a3b95196fc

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
