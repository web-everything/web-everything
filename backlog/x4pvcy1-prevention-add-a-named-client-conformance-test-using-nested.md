---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:src/_includes/project-webdirectives.njk", "we:conformance-vectors/__tests__/webdirectives-ssr.vectors.test.ts", "we:conformance-vectors/webdirectives-ssr.vectors.ts", "we:conformance-vectors/__tests__/webdirectives-ssr.vectors.test.mjs"]
dateOpened: "2026-12-23"
tags: []
---

# Prevention — Add a named client conformance test using nested character references and encoded quotes, with as… (from web-everything/web-everything#7944 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:src/_includes/project-webdirectives.njk:648` — Add a named client conformance test using nested character references and encoded quotes, with assertions on extracted values and write/read round trips.
2. `we:conformance-vectors/__tests__/webdirectives-ssr.vectors.test.ts:296` — Assert that the one-line fixture contains `lazy=""`, and add a deterministic mutation check that deleting it fails the named test.
3. `we:src/_includes/project-webdirectives.njk:652` — Add an author-written comment vector containing both a valued option and a bare option, enforced by a named exact-output conformance test.
4. `we:conformance-vectors/webdirectives-ssr.vectors.ts:486` — Extend the existing `it.each(directives)` coverage test so that every represented directive must have a golden whose open-marker option comes from an input value containing `--`, `>`, `"` and `&`.
5. `we:src/_includes/project-webdirectives.njk:647` — Add named gates to the contract's 'Required implementation gates' section (option decoded once after its quotes are found; decoded option never inserted as markup; client-written marker round-trips; comment-authored directive values escaped), plus a small marker-to-options vector list that a client harness can run.
6. `we:conformance-vectors/__tests__/webdirectives-ssr.vectors.test.ts:296` — In the test, derive the expected marker from the raw input attribute with a small test-local version of the three rules and compare the whole marker with `toBe`, as 'the two escaping goldens are exactly their data, escaped once' already does for data values.
7. `we:src/_includes/project-webdirectives.njk:648` — Add the named client tests and a checked requirement-to-test mapping that requires coverage for each marker producer and consumer.
8. `we:src/_includes/project-webdirectives.njk:653` — Add an exact-output comment-source vector and require both template and comment source cases in the conformance coverage gate.
9. `we:src/_includes/project-webdirectives.njk` — Add executable client conformance cases for extraction order, nested references, and text-only consumption; require these cases when changing the client wire contract.
10. `we:conformance-vectors/__tests__/webdirectives-ssr.vectors.test.ts` — Add a deterministic assertion that the one-line fixture contains exactly lazy="", with a mutation check that removing it fails.
11. `we:src/_includes/project-webdirectives.njk` — Add a comment-input conformance vector and named assertion covering escaped values alongside an unchanged valueless option.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#7944@4c273450a7865ee3c128774a9b708e821d1c0d88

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
