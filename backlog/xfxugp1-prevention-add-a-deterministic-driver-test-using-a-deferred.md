---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:conformance-vectors/plain-parts-harness-contract.md", "we:conformance-vectors/meter.vectors.ts", "we:conformance-vectors/__tests__/meter.vectors.test.mjs"]
dateOpened: "2026-12-25"
tags: []
---

# Prevention — Add a deterministic driver test using a deferred redraw and assert that observation cannot comple… (from web-everything/web-everything#7994 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:conformance-vectors/plain-parts-harness-contract.md:35` — Add a deterministic driver test using a deferred redraw and assert that observation cannot complete before that redraw completes.
2. `we:conformance-vectors/plain-parts-harness-contract.md:64` — Add deterministic observer tests with explicit accessible-tree fixtures for valid group labels, unsupported div/span names, and duplicated non-label text.
3. `we:conformance-vectors/meter.vectors.ts:88` — A test that fails when a vector's description starts with `Faulty samples:` and no line of a contract table, backed by a model sample, covers that case. Extend the model to the hidden-label cases of meter and progress.
4. `we:conformance-vectors/plain-parts-harness-contract.md:64` — Ship small driver self-test samples with the contract: a group named by its label with that label as text inside (count 1), the same with the limit's sentence (count 2), and a page step after render that draws late. Let a test require one sample for each stated counting or waiting rule.
5. `we:conformance-vectors/plain-parts-harness-contract.md:35` — Add a deterministic harness test named `page waits for existing parts to redraw`, using a controlled delayed redraw and asserting that observation occurs only after completion.
6. `we:conformance-vectors/plain-parts-harness-contract.md:64` — Gate the observer with named tests `label name and contained label count once`, `repeated reading and limit sentence count twice`, and `names on unnamed roles do not count`, each asserting the actual occurrence count.
7. `we:conformance-vectors/plain-parts-harness-contract.md:35` — Add a deterministic driver test with a delayed redraw and assert that observation occurs only after completion.
8. `we:conformance-vectors/plain-parts-harness-contract.md:64` — Add deterministic observer tests named `counts a group label once`, `counts repeated limit and reading text twice`, and `ignores names on elements that prohibit naming`, asserting exact counts.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#7994@84361d37c9c4e25ba42d681b16661f3f5f18b161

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
