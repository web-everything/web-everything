---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:conformance-vectors/webdirectives-ssr.vectors.ts", "we:conformance-vectors/__tests__/webdirectives-ssr.vectors.test.mjs"]
dateOpened: "2026-12-29"
tags: []
---

# Prevention — Add a deterministic parameterized test pairing each refused active construct with accepted occurr… (from web-everything/web-everything#8181 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:conformance-vectors/webdirectives-ssr.vectors.ts:1434` — Add a deterministic parameterized test pairing each refused active construct with accepted occurrences inside quoted attributes and comments; apply refusals in the appropriate token context.
2. `we:conformance-vectors/webdirectives-ssr.vectors.ts:1429` — Add one no-break-space sample per place to the existing table: end tag of a text-only element, tag name, after `=`, inner end tag, and svg/math. Or build the pattern from one shared space constant, with a check that `\s` does not appear in `templatesPaired`.
3. `we:conformance-vectors/webdirectives-ssr.vectors.ts:1467` — Use one shared constant for HTML spaces in `attributeNames`, the outer-tag pattern and `templatesPaired`, and add this source to the refused samples in 'sees `type` without a value, and pairs templates outside comments and quoted values'.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8181@b9cda112c2e08e1582cfcbd319d36f0feff5fad3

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
