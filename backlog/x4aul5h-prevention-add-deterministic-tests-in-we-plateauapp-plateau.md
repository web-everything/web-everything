---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/live-adapter-context.test.mjs", "we:src/plateau/data/data.css", "we:tools/live-adapters/adapters/context.mjs", "we:tools/live-adapters/adapters/__tests__/context.test.mjs"]
dateOpened: "2027-01-01"
tags: []
---

# Prevention — Add deterministic tests in we:plateauapp/plateau-app/scripts/live-adapter-context.test.mjs named 'bounds… (from plateauapp/plateau-app#449 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this PR's latest advisory review named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/live-adapter-context.test.mjs` — Add deterministic tests in we:plateauapp/plateau-app/scripts/live-adapter-context.test.mjs named 'bounds default reads to the final 8 MB' and 'reads only the 30 newest sessions', asserting read offsets, byte counts, and selected file identities.
2. `we:src/plateau/data/data.css:370` — Add a browser regression test named 'activates treemap boxes across their full height on coarse pointers', tapping near both vertical edges and asserting the expected navigation.
3. `we:tools/live-adapters/adapters/context.mjs:314` — Add a listing line '- PRIVATE-PROSE: text' whose word is not in `names` to the test 'gives no text of any kind of entry'. For the class: a mutation run over the adapter lines that keep text out, reporting each one that no test catches.
4. `we:tools/live-adapters/adapters/context.mjs:656` — A test that gives `read` a store whose `restore('files')` returns an old-shaped record for an unchanged file, and expects contextParts and no command word. For the class: a version number on stored records, checked in one place.
5. `we:tools/live-adapters/adapters/context.mjs:28` — Wrap lib.tailJson in the test, call `read` without readBytes, and assert that the bytes and `most` asked for are 8 * 1024 * 1024.
6. `we:tools/live-adapters/adapters/context.mjs:233` — One function for skill names that accepts only the shape of a name (no blanks, letters, digits, '-', '_', ':' and '.') and otherwise counts it under x-namesLeft, with a table test that gives prose to each way a skill arrives.

Idempotency key (do not edit): approval-prevention-key:plateauapp/plateau-app#449@a26fa9862a0f4e07383ae6a100e74e97464080e7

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
