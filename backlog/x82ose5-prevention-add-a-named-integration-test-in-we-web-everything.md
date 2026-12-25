---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/gen-webdirectives-ssr-vectors.mjs", "we:src/_includes/block-descriptions/router.njk", "we:src/_includes/block-descriptions/resource-action.njk", "we:src/_includes/project-webportals.njk", "we:docs/agent/platform-decisions.md", "we:src/project-lifecycle.njk", "we:conformance-vectors/__tests__/webdirectives-ssr-export.test.ts", "we:src/_includes/adapter-descriptions/html-adapter.njk", "we:scripts/__tests__/gen-webdirectives-ssr-vectors.test.mjs"]
dateOpened: "2026-12-25"
tags: []
---

# Prevention — Add a named integration test in we:web-everything/conformance-vectors/__tests__/webdirectives-ssr… (from web-everything/web-everything#8072 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/gen-webdirectives-ssr-vectors.mjs:40` — Add a named integration test in we:web-everything/conformance-vectors/__tests__/webdirectives-ssr-export.test.ts, 'export rejects an unlisted source before changing output', which exports a fixture containing an unmappable case and asserts rejection and unchanged destination bytes; removing the production validation call should redden it.
2. `we:src/_includes/block-descriptions/router.njk:867` — Add named router conformance cases for 'configuration getters reject assignment', 'absent scroll uses auto', 'base changes immediately and other configuration changes next navigation', 'account and language changes invalidate old writes', 'same-account sign-in invalidates prior answers', 'anonymous refusal does not reset navigation', 'non-loader refusal waits for caller completion', and 'route-error follows rendering and route-change and permits immediate navigation'; map each requirement to its observable assertions in a deterministic contract-coverage gate.
3. `we:src/_includes/block-descriptions/resource-action.njk:229` — Add named conformance tests 'shadow-root start cancellation prevents handler execution' and 'handler rejection emits error after start', asserting handler invocation counts and event order, and require requirement-to-test mappings for event-contract additions.
4. `we:src/_includes/project-webportals.njk:665` — Add browser sample tests named 'conditional portal moves on breakpoint changes', 'published portal examples preserve expressions', 'sample values render as text', 'user-card omits refused avatar addresses', and 'calendar rerenders with fresh icon nodes'; execute extracted published snippets so changing the guarded sample statements should redden those tests.
5. `we:docs/agent/platform-decisions.md:6449` — Map these rules to named tests 'label matching ignores input order and pairs by timestamp then id' and 'unknown verdict requires a nonempty reason', with assertions on paired events and validation rejection; enforce the mapping when operational guarantees change.
6. `we:src/project-lifecycle.njk:138` — Add or identify a named test 'Stable requires both commit and content hash for every outside dependency', independently omitting each field and asserting refusal; require every machine-checkable lifecycle prerequisite to map to such a gate.
7. `we:scripts/gen-webdirectives-ssr-vectors.mjs:40` — Let `projectVectors()` accept an optional source path or module, and add a test that a suite with an unlisted, unwritable case makes `projectVectors()` itself reject. For the whole class: a mutation gate that removes calls to newly added guard functions and requires a named test to fail.
8. `we:conformance-vectors/__tests__/webdirectives-ssr-export.test.ts:27` — Add a deterministic export integration test using an unconvertible case and asserting that no output is created or modified.
9. `we:src/_includes/block-descriptions/router.njk:867` — Require each new router guarantee to reference a named contract test with observable assertions for defaults, ordering, writes and navigation calls.
10. `we:src/_includes/adapter-descriptions/html-adapter.njk:49` — Run the displayed component samples in deterministic DOM fixtures and assert text nodes, accepted and omitted addresses, warning counts and distinct icon nodes.
11. `we:src/_includes/project-webportals.njk:665` — Add a deterministic browser sample test controlling matchMedia and asserting initial placement and both transitions.
12. `we:docs/agent/platform-decisions.md:6450` — Add deterministic validation tests for each rule and require changed normative guarantees to identify their enforcing test.
13. `we:src/_includes/block-descriptions/router.njk:864` — Add a deterministic contract-coverage gate requiring each new behavioral requirement to reference a named test and its observable assertion.
14. `we:src/_includes/project-webportals.njk:665` — Run named rendering and DOM tests for these samples, and require their test mapping when sample behavior changes.
15. `we:docs/agent/platform-decisions.md:6603` — Require named enforcement tests for changed machine-checkable governance requirements, including independent negative cases for each required field.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8072@5a38683f53644fca5d2b04963bfd454b0e1f3c52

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
