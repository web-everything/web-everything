---
kind: story
size: 2
status: open
scope: ["we:conformance-vectors/webdirectives-ssr.vectors.ts"]
dateOpened: "2026-12-29"
tags: []
---

# Red-team follow-ups [live-reproduced, correctness-in-normal-use] from web-everything/web-everything#8164 (head c796786c5)

Filed mechanically by the red-team gate: the post-accept red team on web-everything/web-everything#8164 (reviewed head `c796786c5129ef8b27c9aaf1e196cefb784ab00f`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:conformance-vectors/webdirectives-ssr.vectors.ts:1425` — (failing-input, degraded) The new template tokenizer rejects valid static CSS containing a comment-opening string.
   - Scenario: Pass assertSsrWireSuite a typeVectors case whose input is '&lt;template type="if" condition="show"&gt;&lt;style&gt;p::before{content:"&lt;!--"}&lt;/style&gt;&lt;p&gt;Hidden branch&lt;/p&gt;&lt;/template&gt;', data is {show:false}, and expectedHtml is '&lt;!-- control:if condition="show" --&gt;&lt;!-- /control:if --&gt;'. It throws SsrWireSchemaError. The tokenizer treats the CSS string as an unclosed HTML comment, although style content is raw text and the template is balanced. This valid static source should be accepted; replacing '&lt;!--' with 'plain' makes the otherwise identical suite pass.
   - Class: live-reproduced (basis: Reproduced by invoking the exported validator directly in Node. An independent HTML tokenizer confirmed that the CSS string remains style text and that both template tags are present. The published contract permits static style content without expressions.)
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
