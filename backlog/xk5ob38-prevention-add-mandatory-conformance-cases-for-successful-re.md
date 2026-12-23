---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:src/_includes/project-webdirectives.njk", "we:conformance-vectors/webdirectives-ssr-harness-contract.md", "we:conformance-vectors/webdirectives-ssr.vectors.ts", "we:conformance-vectors/__tests__/webdirectives-ssr.vectors.test.mjs"]
dateOpened: "2026-12-22"
tags: []
---

# Prevention — Add mandatory conformance cases for successful, rejected, and unavailable directive checks, with… (from web-everything/web-everything#7929 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:src/_includes/project-webdirectives.njk:510` — Add mandatory conformance cases for successful, rejected, and unavailable directive checks, with exact output assertions.
2. `we:src/_includes/project-webdirectives.njk:519` — Require renderer configuration tests that reject escaping bypasses or assert identical escaped output for every supported configuration.
3. `we:conformance-vectors/webdirectives-ssr-harness-contract.md:55` — Gate harness implementations with shared classification tests covering unsupported, failing, passing, and all-skipped runs.
4. `we:conformance-vectors/webdirectives-ssr.vectors.ts:117` — Add a test in we:webdirectives-ssr.vectors.test.ts requiring, for each directive whose vectors interpolate `{{...}}`, at least one vector whose data holds all five characters, and requiring that no raw data string containing `<` appears verbatim in any `expectedHtml` except for a directive that admits markup by name.
5. `we:conformance-vectors/webdirectives-ssr-harness-contract.md:45` — File FUI-SSR-SKIP-CHECK as a card: each harness fails when the open marker of a skipped directive appears in the renderer's output for that vector, with a named test that feeds a falsely skipped renderer.
6. `we:src/_includes/project-webdirectives.njk:519` — File a card to add a refusal form to the vector schema (for example `expectedError`), state the unsafe places as a MUST refuse rule, and have the validator require one refusal vector for each listed place.
7. `we:src/_includes/project-webdirectives.njk:508` — Add named conformance cases for those branches and a deterministic coverage-manifest check requiring each normative guarantee to reference an executable test.
8. `we:conformance-vectors/webdirectives-ssr-harness-contract.md:54` — Add a shared harness acceptance suite covering passed, failed, and skipped outcomes, and require it whenever harness conformance rules change.
9. `we:conformance-vectors/webdirectives-ssr-harness-contract.md:45` — Add a deterministic harness contract suite covering skip eligibility, skipped reporting, and the nonempty-passed requirement.
10. `we:src/_includes/project-webdirectives.njk:509` — Add mandatory conformance cases for checked-markup directives, including unavailable and unsuccessful checks.
11. `we:src/_includes/project-webdirectives.njk:518` — Require renderer integration tests that exercise supported configuration paths and assert escaping remains enabled.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#7929@1cade57b7cfd1dad701eb2e28316236c7c4287f0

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
