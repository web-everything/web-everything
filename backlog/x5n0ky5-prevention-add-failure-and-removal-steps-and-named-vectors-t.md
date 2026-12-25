---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:src/_includes/block-descriptions/picture-pair.njk", "we:conformance-vectors/picture-pair.vectors.ts", "we:conformance-vectors/picture-pair-harness-contract.md", "we:conformance-vectors/__tests__/picture-pair.vectors.test.mjs"]
dateOpened: "2026-12-25"
tags: []
---

# Prevention — Add failure and removal steps and named vectors, then gate requirement coverage with an explicit… (from web-everything/web-everything#8015 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:src/_includes/block-descriptions/picture-pair.njk:35` — Add failure and removal steps and named vectors, then gate requirement coverage with an explicit trigger-to-test mapping that rejects unmapped disappearance causes.
2. `we:conformance-vectors/picture-pair.vectors.ts:143` — Add the two-picture fallback vector and require both picture-count branches in a machine-checked mapping for the part-focus naming requirement.
3. `we:conformance-vectors/picture-pair.vectors.ts:141` — A deterministic check in we:picture-pair.vectors.test.ts: every case with a `hold` step or a `heldBack` picture that has an `alt` and `src` must list `unseen` in `observeVia`.
4. `we:src/_includes/block-descriptions/picture-pair.njk:35` — Run branch coverage on the model file we:picture-pair.fixture.ts with the right part only, and fail when a branch of the model is reached by no case.
5. `we:conformance-vectors/picture-pair-harness-contract.md:198` — A check:standards rule that each MUST of a block description names a case, or an entry under "Not graded" that carries a backlog id, so that a disclosed gap is also a filed one.
6. `we:src/_includes/block-descriptions/picture-pair.njk:35` — Require a structured mapping from each new behavioral branch to a named vector and observable assertions, with a deterministic check rejecting missing mappings or references.
7. `we:src/_includes/block-descriptions/picture-pair.njk:35` — Extend the harness with failure and removal transitions and add named fallback cases; enforce a deterministic mapping from each normative transition to a registered test case.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8015@e5006eefcefe986317a802bd08b842347ddab789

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
