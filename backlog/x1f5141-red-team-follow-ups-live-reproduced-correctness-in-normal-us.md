---
kind: story
size: 2
status: open
scope: ["we:blocks/renderers/jsx/render-strategy/crossStrategy.ts"]
dateOpened: "2027-01-01"
tags: []
---

# Red-team follow-ups [live-reproduced, correctness-in-normal-use] from web-everything/web-everything#8346 (head ea56aecd1)

Filed mechanically by the red-team gate: the post-accept red team on web-everything/web-everything#8346 (reviewed head `ea56aecd133a84d622828c1de020ab2ed969b5f3`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:blocks/renderers/jsx/render-strategy/crossStrategy.ts:1199` — (failing-input, degraded) A backtick inside a template substitution bypasses JavaScript-text protection.
   - Scenario: lift('&lt;p&gt;{'x${"'"} {{x}}'}&lt;/p&gt;') returns '&lt;p&gt;{'x${"'"} {x}'}&lt;/p&gt;' with lossy=false and no diagnostics. The rendered string changes from 'x' {{x}}' to 'x' {x}'. The scanner mistakes the backtick inside the substitution's quoted string for the surrounding template's closing delimiter. It should preserve the source and report interpolation-in-code.
   - Class: live-reproduced (basis: Reproduced in Node using the checked-out converter with TypeScript annotations erased in memory. Evaluating the original and returned JavaScript template expressions confirmed different string values.)
   - Also class: correctness-in-normal-use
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
