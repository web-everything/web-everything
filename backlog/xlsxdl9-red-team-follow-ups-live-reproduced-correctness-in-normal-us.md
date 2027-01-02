---
kind: story
size: 2
status: open
scope: ["we:blocks/renderers/jsx/render-strategy/crossStrategy.ts"]
dateOpened: "2027-01-01"
tags: []
---

# Red-team follow-ups [live-reproduced, correctness-in-normal-use] from web-everything/web-everything#8346 (head 56a4cfe20)

Filed mechanically by the red-team gate: the post-accept red team on web-everything/web-everything#8346 (reviewed head `56a4cfe20b4f1bd2f4131b30bfe9b1f3ab91baed`) found these, Claude's re-check confirmed them, and the setting `redTeam.confirmedBreaks` files their class as a follow-up card instead of blocking the PR:

1. `we:blocks/renderers/jsx/render-strategy/crossStrategy.ts:483` — (failing-input, degraded) Dollar-alias key extraction removes text from quoted attributes and keys from nested JSX.
   - Scenario: lower('{xs.map($x =&gt; &lt;li title="example key={$x.id}"/&gt;)}') returns '&lt;template is="for-each" items="xs" item="$x" key="id"&gt;&lt;li title="example"/&gt;&lt;/template&gt;' with lossy:false and no diagnostics. The title must retain its literal text, and no loop key should be created. Likewise, '{xs.map($x =&gt; &lt;li icon={&lt;i key={$x.id}/&gt;}/&gt;)}' incorrectly transfers the nested i element's key to the loop. Extract only an actual key attribute on the root element.
   - Class: live-reproduced (basis: Executed both inputs against head and the pre-change blob. The pre-change converter preserves these attributes; the newly escaped dollar alias enables the context-insensitive regex to remove them.)
   - Also class: correctness-in-normal-use
   - Claude's re-check: demonstrated break
2. `we:blocks/renderers/jsx/render-strategy/crossStrategy.ts:1432` — (edge-case, degraded) The claimed L20 string-preservation fix still silently changes strings containing escaped quotes in tag-like text.
   - Scenario: lift receives the valid source &lt;p&gt;{'&lt;b title="\'"&gt;}{{x}}&lt;/b&gt;'}&lt;/p&gt; and returns &lt;p&gt;{'&lt;b title="\'"&gt;}{x}&lt;/b&gt;'}&lt;/p&gt; with lossy:false and empty diagnostics. The escaped quote inside the apparent tag causes quote tracking to end prematurely, so the interpolation inside the JavaScript string remains unprotected. Preserve the original string and emit interpolation-in-code, as the newly completed L20 case promises.
   - Class: live-reproduced (basis: Executed lift and evaluated the embedded JavaScript strings before and after conversion, confirming different string values. This behavior also exists before the PR, but directly contradicts its newly claimed L20 repair and removal of that backlog row.)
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
