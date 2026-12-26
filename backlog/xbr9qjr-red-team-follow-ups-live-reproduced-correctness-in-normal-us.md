---
kind: story
size: 2
status: open
scope: ["we:blocks/renderers/jsx/render-strategy/crossStrategy.ts"]
dateOpened: "2026-12-26"
tags: []
---

# Red-team follow-ups [live-reproduced, correctness-in-normal-use] from web-everything/web-everything#8109 (head 9cc0205d6)

Filed mechanically by the red-team gate: the post-accept red team on web-everything/web-everything#8109 (reviewed head `9cc0205d6615adf4494ff27f8b7dd15ab564a1b6`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:blocks/renderers/jsx/render-strategy/crossStrategy.ts:955` — (edge-case, degraded) The unbounded regex scanner mistakes a long division expression for a regex and skips a JavaScript closing brace.
   - Scenario: Call lift('&lt;div&gt;{ready ? &lt;b&gt;&lt;/b &gt; / ' + 'a'.repeat(250) + ' : 1} / &lt;template is="if" condition="ok"&gt;&lt;i&gt;x&lt;/i&gt;&lt;/template&gt;&lt;/div&gt;'). Head returns the source unchanged with directive-in-code, although the template is outside the JavaScript braces. The division slash after &lt;/b &gt; is mistaken for a regex opener, and the slash in the following JSX text becomes its terminator. The previous implementation correctly replaces the template with {ok && &lt;i&gt;x&lt;/i&gt;} without diagnostics; head should do likewise.
   - Class: live-reproduced (basis: Executed lift from head and the pre-change blob with TypeScript stripped in memory. Confirmed the regression with a 250-character identifier; removing whitespace before the closing tag's final angle bracket restores correct conversion.)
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
