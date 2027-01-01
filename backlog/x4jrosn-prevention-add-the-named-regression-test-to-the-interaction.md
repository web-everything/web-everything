---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:tests/interaction/fixtures/router-tab.ts", "we:tests/interaction/fixtures/__tests__/router-tab.test.mjs"]
dateOpened: "2026-12-31"
tags: []
---

# Prevention — Add the named regression test to the interaction suite using an adapter with no we:package.json i… (from web-everything/web-everything#8279 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this PR's latest advisory review named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:tests/interaction/fixtures/router-tab.ts:33` — Add the named regression test to the interaction suite using an adapter with no we:package.json in any ancestor; assert sibling-module requests return 200 and parent-file requests return 404.
2. `we:tests/interaction/fixtures/router-tab.ts:33` — Add a case that puts an adapter in a temporary folder with no we:package.json above it and expects 200 for a file beside it and 404 for one in the parent folder. For the class: a mutation check over the fixture's guard branches that fails when a changed return value reddens no test.
3. `we:tests/interaction/fixtures/router-tab.ts:43` — Add one request from the test page to another origin's /router-adapter-files address, and one from a sandboxed frame whose Origin is null, or drop the redundant conditions. The same mutation check over guard conditions would catch the class.
4. `we:tests/interaction/fixtures/router-tab.ts:33` — Add a deterministic regression test for the no-package fallback to the required interaction suite, using a fixture with no we:package.json anywhere in its ancestry.
5. `we:tests/interaction/fixtures/router-tab.ts:35` — Add an automated fallback case with no we:package.json ancestor, asserting that a sibling module loads and a module outside the adapter folder is refused.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8279@2c6ca8654d3a894cca5eff0ad9e90b651f85d9db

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
