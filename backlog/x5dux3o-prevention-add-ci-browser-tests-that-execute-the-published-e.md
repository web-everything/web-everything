---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:src/_includes/project-webdirectives.njk", "we:scripts/__tests__/intents-plugs-fold-contracts.test.mjs", "we:src/plugs.njk", "we:conformance-vectors/__tests__/webdirectives-ssr.vectors.test.ts", "we:conformance-vectors/webdirectives-ssr.vectors.ts", "we:conformance-vectors/webdirectives-ssr-harness-contract.md", "we:src/_includes/plug-descriptions/customcontext.njk", "we:conformance-vectors/__tests__/webdirectives-ssr.vectors.test.mjs"]
dateOpened: "2026-12-25"
tags: []
---

# Prevention — Add CI browser tests that execute the published examples and assert each documented lifecycle tra… (from web-everything/web-everything#8049 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:src/_includes/project-webdirectives.njk` — Add CI browser tests that execute the published examples and assert each documented lifecycle transition.
2. `we:scripts/__tests__/intents-plugs-fold-contracts.test.mjs:24` — Gate these documentation examples with executable subscription tests covering both parser availability paths and value updates.
3. `we:src/plugs.njk:50` — Add a parameterized rendering test for both templates across retired and non-retired lifecycle statuses.
4. `we:conformance-vectors/__tests__/webdirectives-ssr.vectors.test.ts:96` — Add a unit test that gives the sensitive fixture values a fixed prefix such as 'made-up-' and asserts that no expectedHtml in typeVectors contains it, that the not-an-entry and own-entries goldens have empty output, and that the five object/list ids exist.
5. `we:conformance-vectors/webdirectives-ssr.vectors.ts:1465` — Run the 'covers every kind of place' and 'refuses a refusal that is malformed' tests with it.each over both refusals and typeRefusals, and compare each twin's input with the older input after undoing the spelling change.
6. `we:conformance-vectors/webdirectives-ssr-harness-contract.md:87` — Add vectors for key, match and items with an inherited name, plus a corpus test that requires an inherited-name case for each path-taking position: {{…}}, condition, match, items and key.
7. `we:src/_includes/project-webdirectives.njk:59` — Add a deterministic browser test gate exercising the published examples and explicitly named lifecycle cases.
8. `we:src/_includes/plug-descriptions/customcontext.njk:7` — Gate the context example with parameterized behavioral tests for parser present, parser absent, and initial-value-only states.
9. `we:src/plugs.njk:50` — Add a deterministic rendering test matrix covering retirement independently of lifecycle status on both pages.
10. `we:src/_includes/project-webdirectives.njk:29` — Add a deterministic browser-test gate exercising the published examples and their documented lifecycle transitions.
11. `we:scripts/__tests__/intents-plugs-fold-contracts.test.mjs:24` — Run the documented context example in an automated test with parser-present and parser-absent fixtures and explicit notification assertions.
12. `we:src/plugs.njk:51` — Add a deterministic rendered-output test covering conflicting retirement/status values on both surfaces.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8049@2ccd6b9ce45eb28083ce2203ab2cafa8b1855d8e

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
