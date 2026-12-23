---
kind: story
size: 2
status: open
scope: ["we:conformance-vectors/webdirectives-ssr.vectors.ts"]
dateOpened: "2026-12-23"
tags: []
---

# Red-team follow-ups [live-reproduced, coverage-or-style] from web-everything/web-everything#7941 (head 8d17c43ca)

Filed mechanically by the red-team gate: the post-accept red team on web-everything/web-everything#7941 (reviewed head `8d17c43caacb7411fcc48b9c7a57675243395fd2`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:conformance-vectors/webdirectives-ssr.vectors.ts:969` — (failing-input, degraded) The refusal schema rejects the required plaintext case without an expression
   - Scenario: Pass assertSsrWireSuite a valid suite whose refusals contains an entry with input '&lt;template is="if" condition="show"&gt;&lt;plaintext&gt;&lt;/template&gt;', data {"show":true}, expectedError 'UnsafeTemplateExpression', and nonempty id and description. It throws SsrWireSchemaError because the input lacks an interpolation. The new specification explicitly requires refusing plaintext even without an expression, so this is a valid refusal that the schema should accept. Currently that required behavior cannot be represented in the validated conformance corpus.
   - Class: live-reproduced (basis: A read-only Node probe imported the actual TypeScript module and reproduced the rejection. The canonical suite validated successfully and matched its committed JSON projection. This finding concerns the schema; no renderer failure is claimed.)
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
