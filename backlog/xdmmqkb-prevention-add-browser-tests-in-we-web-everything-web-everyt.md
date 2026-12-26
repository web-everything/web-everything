---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:src/_includes/block-descriptions/router.njk", "we:tests/interaction/fixtures/change-in-place.mjs", "we:tests/interaction/fixtures/__tests__/change-in-place.test.mjs"]
dateOpened: "2026-12-26"
tags: []
---

# Prevention — Add browser tests in we:web-everything/web-everything/tests/interaction/router-example.spec.ts na… (from web-everything/web-everything#8105 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:src/_includes/block-descriptions/router.njk:776` — Add browser tests in we:web-everything/web-everything/tests/interaction/router-example.spec.ts named 'account change closes an old-account modal', 'account change stops old-account media', and 'account change clears an old-account selection'; assert dialog.open is false, media.paused is true, and no selection remains in the old part. Run them in the existing test gate.
2. `we:src/_includes/block-descriptions/router.njk:774` — Add 'account change hides parts with an explicit display style' in we:web-everything/web-everything/tests/interaction/router-example.spec.ts, using a competing display declaration and asserting actual invisibility after the change; include it in the existing browser-test gate.
3. `we:tests/interaction/fixtures/change-in-place.mjs:73` — Add the trial case as a named test: refocus at the first blur, replace the field at the second, and expect the text not to be visible. For the class: a mutation gate that deletes each statement of changeInPlace() and requires a red test.
4. `we:tests/interaction/fixtures/change-in-place.mjs:72` — Run this test for both cases, 'outside' and 'router', as the test before it does. The same mutation gate on changeInPlace() would have shown it.
5. `we:src/_includes/block-descriptions/router.njk:776` — Do the three steps in the fixture, with one named test each (dialog closed, audio paused, selection empty). For the class: a check that every MUST in this section names a test or is marked as untested.
6. `we:tests/interaction/fixtures/change-in-place.mjs:61` — Also set `app.cache = new Map()` in the early return, and add the cache size to what that test expects.
7. `we:src/_includes/block-descriptions/router.njk:774` — Add the behavioral tests and a deterministic documentation gate requiring each explicit guarantee to reference a named test present in the suite.
8. `we:src/_includes/block-descriptions/router.njk:776` — Add a checked guarantee-to-test manifest requiring each documented behavioral guarantee to reference a named browser test with an observable assertion, including these four hiding cases.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8105@fe94461cf83bef5de949d3fd5f53c83074952c8d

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
