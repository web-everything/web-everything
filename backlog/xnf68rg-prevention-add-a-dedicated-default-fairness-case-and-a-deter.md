---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:conformance-vectors/live-region-status.vectors.ts", "we:conformance-vectors/record-lanes-harness-contract.md", "we:conformance-vectors/webdirectives-ssr.vectors.ts", "we:conformance-vectors/__tests__/live-region-status.vectors.test.mjs", "we:conformance-vectors/__tests__/webdirectives-ssr.vectors.test.mjs"]
dateOpened: "2026-12-29"
tags: []
---

# Prevention — Add a dedicated default-fairness case and a deterministic suite check requiring both omitted-sett… (from web-everything/web-everything#8181 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:conformance-vectors/live-region-status.vectors.ts:162` — Add a dedicated default-fairness case and a deterministic suite check requiring both omitted-setting and explicit-setting coverage for lostAfter.
2. `we:conformance-vectors/record-lanes-harness-contract.md:134` — Add a check to the vectors tests: every case named on a 'follows a refused address by a script' line must have at least one refused link that is an http(s) address with a user name, or another scheme that a browser opens (not `false`, not `javascript:void(0)`).
3. `we:conformance-vectors/webdirectives-ssr.vectors.ts:1424` — Add a test that compares `templatesPaired` with a real HTML parser (parse5) over a table of all raw-text, plaintext, noscript and CDATA forms, and fails when the check accepts a source that the parser leaves unclosed. A smaller fix is to refuse `<plaintext`, `<noscript` and `<![CDATA[` outright.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8181@9d4dcb6cb4c1dba3b4b899ee0c2ed77beb3c94ce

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
