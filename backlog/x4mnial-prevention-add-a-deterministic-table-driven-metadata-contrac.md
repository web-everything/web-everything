---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:custom-elements.json", "we:src/_data/blocks/badge.json"]
dateOpened: "2027-01-01"
tags: []
---

# Prevention — Add a deterministic, table-driven metadata contract test covering every changed union, including… (from web-everything/web-everything#8325 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this PR's latest advisory review named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:custom-elements.json:164` — Add a deterministic, table-driven metadata contract test covering every changed union, including empty-string and null alternatives, and verify matching generated manifest entries.
2. `we:src/_data/blocks/badge.json:18` — Add a deterministic gate in check:standards or we:gen-cem.test.mjs: regenerate the manifest in memory and compare it with the committed we:custom-elements.json, and require that each quoted word of a union type appears in that entry's description.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8325@858e7e08f2eec90dc2fad2324eb8873b4de8c947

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
