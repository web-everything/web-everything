---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:src/_includes/project-webportals.njk", "we:src/_includes/project-webdirectives.njk", "we:src/plugs.njk", "we:conformance-vectors/webdirectives-ssr.vectors.ts", "we:conformance-vectors/__tests__/webdirectives-ssr.vectors.test.ts", "we:conformance-vectors/__tests__/webdirectives-ssr.vectors.test.mjs"]
dateOpened: "2026-12-25"
tags: []
---

# Prevention — Add an executable documentation-example test using two headings with distinct IDs and a conflicti… (from web-everything/web-everything#8049 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:src/_includes/project-webportals.njk:183` — Add an executable documentation-example test using two headings with distinct IDs and a conflicting page-level ID, and run it in CI.
2. `we:src/_includes/project-webdirectives.njk:25` — Create a CI browser suite that executes the published snippets, with named cases "template upgrade and mutation lifecycle", "comment upgrade versus hydration", "script lifecycle and rejected names", "context attachment and subscription values", "keypath evaluator renders interpolation", and "portal moves and restores original nodes"; assert the documented callbacks, values, node identities and cleanup.
3. `we:src/plugs.njk:50` — Add CI rendering tests for both templates using retired=true with active and concept statuses, asserting Retired text and the listing's neutral tone, plus a non-retired control.
4. `we:conformance-vectors/webdirectives-ssr.vectors.ts:940` — Add cases for an inherited name in `key`, `items` and `match`, plus a unit test that lists every path-taking position (text, condition, items, key, match) and requires at least one own-entries case for each.
5. `we:conformance-vectors/__tests__/webdirectives-ssr.vectors.test.ts:96` — Add a unit test over `typeVectors` that marks sensitive data values (`made-up-*`, inherited-name output, `{{@secrets.token}}` inside a passed-through template) and asserts that they never appear in `expectedHtml` where they must not, and that the object/list ids exist.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8049@477716892e542d3daad33e9d8332bfb31ae3dccd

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
