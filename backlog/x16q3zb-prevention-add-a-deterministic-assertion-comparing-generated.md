---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/gen-wrapper/__tests__/genWrapper.test.mjs", "we:src/_includes/block-descriptions/record-table.njk", "we:conformance-vectors/observed.ts", "we:conformance-vectors/record-list.vectors.ts", "we:conformance-vectors/__tests__/observed.test.mjs", "we:conformance-vectors/__tests__/record-list.vectors.test.mjs"]
dateOpened: "2026-12-29"
tags: []
---

# Prevention — Add a deterministic assertion comparing generated event bindings against independently enumerated… (from web-everything/web-everything#8169 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/gen-wrapper/__tests__/genWrapper.test.mjs:1255` — Add a deterministic assertion comparing generated event bindings against independently enumerated expected events for each element and target.
2. `we:src/_includes/block-descriptions/record-table.njk:106` — Gate this contract with named conformance cases asserting empty-state appearance and removal while preserving container identity for lists, tile sets, and groups.
3. `we:conformance-vectors/observed.ts:75` — Add `expect(like(JSON.parse('{"__proto__":{}}'), { x: 1 })).toBe(false)` to we:observed.test.ts. For the class, run a mutation test over the published judge files (we:conformance-vectors/observed.ts, we:detail-panel.vectors.ts, we:picture-pair.vectors.ts) that fails on surviving mutants.
4. `we:conformance-vectors/record-list.vectors.ts:115` — In we:record-list.vectors.test.ts, require that every key named in a line is observed by at least one case of that line, and that each key whose expected values include `null` also has a case that expects a value other than `null`.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8169@cd614d6793de9612ae475e9b0a447c34ee2a79db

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
