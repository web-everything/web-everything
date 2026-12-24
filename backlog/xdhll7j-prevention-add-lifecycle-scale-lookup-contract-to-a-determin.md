---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:backlog/8636-reconcile-we-conformance-level-scales-and-stale-maturity-ref.md", "we:docs/agent/block-standard.md", "we:src/project-lifecycle.njk"]
dateOpened: "2026-12-24"
tags: []
---

# Prevention — Add lifecycle_scale_lookup_contract to a deterministic documentation gate and reference it from A… (from web-everything/web-everything#7971 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:backlog/8636-reconcile-we-conformance-level-scales-and-stale-maturity-ref.md` — Add lifecycle_scale_lookup_contract to a deterministic documentation gate and reference it from A1.
2. `we:backlog/8636-reconcile-we-conformance-level-scales-and-stale-maturity-ref.md` — Gate the lookup's expected owner URLs and rendered anchors, and record a named review case for any proposed vocabulary merge.
3. `we:docs/agent/block-standard.md` — Reference named checker regression tests from A3, asserting warning severity and block-only scope with explicit block and non-block fixtures.
4. `we:docs/agent/block-standard.md:99` — Move the two implementedBy checks into an exported validator in we:check-standards-rules.mjs, with a case for each: active without implementedBy warns, and a non-@frontierui/blocks reference errors. For the class, add a check that every err/warn rule in we:check-standards.mjs has a test that names it.
5. `we:backlog/8636-reconcile-we-conformance-level-scales-and-stale-maturity-ref.md:36` — Add a check:standards rule that every internal /page/#fragment link in src and docs/agent resolves to an id on the target page. It would cover A2's links and this anchor. A1 stays a review judgment.
6. `we:backlog/8636-reconcile-we-conformance-level-scales-and-stale-maturity-ref.md:36` — Add named checks for scale coverage and separation, proposed-product wording, owner-link resolution, and warning scope, then require acceptance criteria to reference those checks. Suggested test names are lifecycle_scale_catalog, lifecycle_scale_owner_links, and active_implementation_warning_scope; none was verified.
7. `we:backlog/8636-reconcile-we-conformance-level-scales-and-stale-maturity-ref.md` — Add a deterministic acceptance-to-test mapping check and named assertions for the scale inventory, owner-link targets, and checker warning severity and entity scope.
8. `we:src/project-lifecycle.njk:72` — Add a gate to check:standards or the built-site checks that fails when a same-site href with a #fragment has no matching id on its target page.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#7971@2f77c10b142aae546eb2402f9d2469b6c8ff2f33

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
