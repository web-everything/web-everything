---
kind: story
size: 3
status: open
scope: ["we:backlog/3678-webdirectives-ssr-wire-format-define-html-escaping-behavior.md", "we:conformance-vectors/webdirectives-ssr-harness-contract.md", "we:src/_includes/project-webexpressions.njk", "we:conformance-vectors/__tests__/webdirectives-ssr.vectors.test.ts"]
dateOpened: "2026-12-22"
tags: []
---

# Prevention — Run the proposed JSON suite against a recorded Frontier UI reference revision in CI and require a… (from web-everything/web-everything#7929 review)

Filed mechanically by the unattended review loop (#2749) — every finding below reduced web-everything/web-everything#7929's review (reviewed head `f6986f881ac088929375191b0638a699cdf9df85`) to prevention-outstanding by naming a guard neither captured nor filed:

1. `we:backlog/3678-webdirectives-ssr-wire-format-define-html-escaping-behavior.md:31` — Run the proposed JSON suite against a recorded Frontier UI reference revision in CI and require a complete passing report; SSR-REFERENCE-PREFLIGHT already records this follow-up.
2. `we:conformance-vectors/webdirectives-ssr-harness-contract.md:94` — Require executable downstream test-file and case mappings with passing CI results for each implementation guarantee. The renderer and harness follow-ups are already filed in backlog 3534.
3. `we:src/_includes/project-webexpressions.njk:843` — Add a client integration CI test covering insertion, hydration and explicit upgrade with expression-like values and keys; FUI-SSR-LITERAL-HYDRATION already files this follow-up in backlog 3678.
4. `we:conformance-vectors/webdirectives-ssr-harness-contract.md:90` — A cross-repo gate that reads the required test names from the harness contract and fails when a Frontier UI harness has no test with that name.
5. `we:backlog/3678-webdirectives-ssr-wire-format-define-html-escaping-behavior.md:29` — Extend the unchecked-scope-box rule in we:check-standards-rules.mjs from resolved epics to every resolved card, requiring each open box to cite an open backlog item.
6. `we:conformance-vectors/__tests__/webdirectives-ssr.vectors.test.ts:76` — Extend the exact-equality test 'the two escaping goldens are exactly their data, escaped once' to the switch, resource-loader and defer goldens, or have the gate check every interpolation position by parsing expectedHtml.
7. `we:src/_includes/project-webexpressions.njk:843` — Implement the named client regression test under FUI-SSR-LITERAL-HYDRATION and gate client changes on assertions that insertion and explicit upgrade preserve literal text and key values.
8. `we:backlog/3678-webdirectives-ssr-wire-format-define-html-escaping-behavior.md:31` — Gate vector changes on the pinned reference-renderer preflight described by SSR-REFERENCE-PREFLIGHT, requiring all vector results and failing when execution is unavailable.
9. `we:conformance-vectors/webdirectives-ssr-harness-contract.md:96` — Implement the already-filed SSR-EXPECTED-ERROR, SSR-CONFIG-GATES and FUI-SSR-SKIP-CHECK work, and require the named executable gates in each implementation's CI.
10. `we:src/_includes/project-webexpressions.njk:843` — Implement the already-filed FUI-SSR-LITERAL-HYDRATION task as a mandatory client test asserting unchanged text and key identity across all three lifecycle paths.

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
