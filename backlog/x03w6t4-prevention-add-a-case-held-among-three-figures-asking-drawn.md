---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:conformance-vectors/picture-pair.vectors.ts", "we:conformance-vectors/__tests__/picture-pair.vectors.test.mjs"]
dateOpened: "2027-01-01"
tags: []
---

# Prevention — Add a case held/among-three-figures asking drawn, files and unseen, with a faulty sample that ign… (from web-everything/web-everything#8298 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this PR's latest advisory review named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:conformance-vectors/picture-pair.vectors.ts:122` — Add a case `held/among-three-figures` asking `drawn`, `files` and `unseen`, with a faulty sample that ignores the mark with three figures. As a gate, a test that requires a held variant with `unseen` for each way figures can enter or be counted (one, two, three, added).
2. `we:conformance-vectors/picture-pair.vectors.ts:136` — Add a case such as `held/added-while-open` with `add` of a held figure that has `src` and `alt`, asking `drawn` and `unseen`, with its own faulty sample. The same gate as for three figures would catch it: a held variant with `unseen` for each step that brings in a figure.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8298@442607d48f3542a9c6270ee791e94b6e5269df0b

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
