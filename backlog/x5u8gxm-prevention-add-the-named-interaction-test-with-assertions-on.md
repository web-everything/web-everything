---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:src/_includes/block-descriptions/router.njk", "we:tests/interaction/router-example.spec.ts"]
dateOpened: "2026-12-31"
tags: []
---

# Prevention — Add the named interaction test with assertions on the resulting full URL, and run it in the exist… (from web-everything/web-everything#8262 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this PR's latest advisory review named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:src/_includes/block-descriptions/router.njk:636` — Add the named interaction test with assertions on the resulting full URL, and run it in the existing test gate; this coverage requirement needs backlog capture.
2. `we:tests/interaction/router-example.spec.ts:3412` — Add a table-driven test of skip eligibility to the deterministic test gate; this coverage requirement needs backlog capture.
3. `we:src/_includes/block-descriptions/router.njk:636` — Add a browser test in the 'redirects' group: on a page whose path starts with `//`, a guard answers `(to, from) => from.url.href`, and the address afterwards is exactly the earlier one. As a class guard, add a check:standards rule that each new normative sentence in the guard-rules list names its test.
4. `we:src/_includes/block-descriptions/router.njk:636` — Change the type comment to 'an address: send the person there' and add the consequence to the new sentence. A small check:standards rule could flag 'redirect to this path' and samples that return `from.path` or `to.path` from a guard in block descriptions.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8262@a3e923dd1d7e52b5ba80688ef6b4fd950c40640f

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
