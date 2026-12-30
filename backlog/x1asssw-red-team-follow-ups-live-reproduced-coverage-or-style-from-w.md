---
kind: story
size: 2
status: open
scope: ["we:conformance-vectors/webdirectives-ssr.vectors.ts"]
dateOpened: "2026-12-29"
tags: []
---

# Red-team follow-ups [live-reproduced, coverage-or-style] from web-everything/web-everything#8181 (head 9d4dcb6cb)

Filed mechanically by the red-team gate: the post-accept red team on web-everything/web-everything#8181 (reviewed head `9d4dcb6cb4c1dba3b4b899ee0c2ed77beb3c94ce`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:conformance-vectors/webdirectives-ssr.vectors.ts:1433` — (failing-input, degraded) Valid template text containing Unicode spaces is rejected
   - Scenario: Pass assertSsrWireSuite a valid vector whose input is &lt;template is="if" condition="show"&gt;&lt;p&gt;10^(at)a0€&lt;/p&gt;&lt;/template&gt;, with the price containing U+00A0. The new whole-input whitespace check throws SsrWireSchemaError even though this character is ordinary HTML text and the templates are balanced. Replacing it with an ASCII space or &nbsp; passes. U+202F fails likewise. The validator should accept these characters in text and restrict its whitespace-syntax checks to markup.
   - Class: live-reproduced (basis: Direct Node probes against the exported validator reproduced rejection of literal U+00A0 and U+202F in otherwise valid suites; ASCII-space and &nbsp; controls passed. The check also affects type-spelling vectors.)
   - Also class: coverage-or-style
   - Claude's re-check: demonstrated break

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
