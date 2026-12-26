---
kind: story
status: open
size: 5
dateOpened: "2026-12-26"
tags: [jsx]
scope: ["we:blocks/renderers/jsx/render-strategy/crossStrategy.ts", "we:blocks/__tests__/unit/renderers/crossStrategy.test.ts"]
---

# JSX converter: sources that it still converts wrongly without a word

The review of PR #8071 found these in `we:blocks/renderers/jsx/render-strategy/crossStrategy.ts`. They were there before that PR, except where it says so. Each needs a right result or a diagnostic; a diagnostic is enough.

## `lift`

| Input | Result now |
|---|---|
| `<br>`, `<p>x`, `<b>x</p>` | stays, and is no JSX |
| `<p>a {b} c</p>`, `<p>{</p>`, `<p>{{a}} }</p>` | braces in a text become code, or no JSX |
| `<p>a < b</p>`, `<a href=x>`, `<a @click="x">` | stays, and is no JSX |
| `<!DOCTYPE html>`, `<!-- a` without an end, `<style>.a{color:red}</style>`, `<p x.y="1">` | stays, and is no JSX |
| `BIND-TEXT`, `<TEMPLATE is="if">` in capitals | stays as it is |
| a loop with a key around `<a:b.c>` or `<menu.sub-item>` | the key stands right, but JSX has no such name |
| `<b>{{ '&lt;' }}</b>` | `{'&lt;'}` shows `&lt;`, where the page shows `<` |
| a loop around `{{@item.name}}, `, or a loop or an `if` around `<b>x</b> ` | repaired in the advisory fix: boundary whitespace becomes explicit JSX strings; a keyed body with sibling whitespace stays unchanged with a diagnostic |
| an `if` whose condition is `0` or `NaN` | repaired in the advisory fix: a null false branch renders no text; the random oracle now uses template truthiness |
| `<template type="for-each" items="rows as user"><p title={user.name}>x</p></template>` | the braces are kept, and their `user` is now the row, without a diagnostic; a template gives such braces no value. A loop without `as` whose body has a single brace beside the `{{ }}` of texts stays as it is, with a diagnostic, when it says `item` there or reads it without `@`; otherwise it is converted. A `{{ }}` that holds neither an expression nor a name counts as such a brace. A loop with `item="item"` and `title={item.x}` in its body was converted before that PR; now it stays, with the diagnostic |
| `<b a={ok ? <i a={(x) => /}/}>t</i> : ok && <template is="if" condition="ok">x</template>}/>` | a `}` in a regular expression in the braces of an attribute ends the tag too early. When that tag stands in other braces, a directive after it there is converted, without a diagnostic, and the result is no JSX. It was so before that PR for an `if` and for a loop with `as`; a loop without `as` stayed as it was |
| `{[x / /}/, typeof <template is="if" condition="ok">x</template>]}` | after a division, a regular expression isn't read. A `}` in it ends the braces too early, and a directive after it in the JavaScript is converted without a diagnostic. It was so before that PR for an `if` and for a loop with `as`; a loop without `as` stayed as it was |
| `<div>{ok ? <div title={/'/.test(x)}>a</div> : <template is="if" condition="ok">x</template>}</div>` | a lone quote in a regular expression in the braces of an attribute hides the end of that tag. Its end tag is then paired with an element around it, and a directive after it in the JavaScript is converted without a diagnostic; the result is no JSX. It was so before that PR for an `if` and for a loop with `as`; a loop without `as` stayed as it was |
| `{f(<b>{'</b>'}</b>, <template is="if" condition="ok">x</template>)}` | a tag inside a JavaScript string is paired with the real ones, so a directive after it in the JavaScript is converted without a diagnostic, and the result is no JSX. It was so before that PR for an `if` and for a loop with `as`; a loop without `as` stayed as it was |
| `<div>{ok ? <div>a</div> ://no </div> here⏎ <template is="if" condition="ok">x</template>}</div>` | a `//` comment right after a `:` is taken for an address, so a tag or a brace in it counts, and a directive after it in the JavaScript is converted without a diagnostic; the result is no JSX. It was so before that PR for an `if` and for a loop with `as`; a loop without `as` stayed as it was |
| `<p>{f(<div>{/* this <div> is needed */} See //x.y/z</div>, {⏎ a: 1,⏎ }, <template is="if" condition="ok">x</template>)}</p>` | the `//` in the text is taken for a comment that hides the end tag, with the same result. It was so before that PR for an `if` and for a loop with `as`; a loop without `as` stayed as it was |
| `<div>{ok ? <div tip={<p>a // b</p>}>a</div> :⏎ <template is="if" condition="ok">x</template>}</div>` | a `//` in the text of an element in the braces of an attribute is taken for a comment, which hides the end of the tag. A directive after it in the JavaScript is converted without a diagnostic, and the result is no JSX. It was so before that PR for an `if` and for a loop with `as`; a loop without `as` stayed as it was |
| `<div>{ok ? <div title={x/* don't */}>a</div> : <template is="if" condition="ok">x</template>}</div>` | a comment in the braces of an attribute is only seen after a blank or one of `{ ( , ;`. After another sign a lone quote in it hides the end of that tag, a directive after it in the JavaScript is converted without a diagnostic, and the result is no JSX. It was so before that PR for an `if` and for a loop with `as`; a loop without `as` stayed as it was |
| `{x / /<>/ && <template is="if" condition="ok">x</template>}` | the same, for a `<>` in it begins a fragment. It was so before that PR for an `if` and for a loop with `as`; a loop without `as` stayed as it was |
| `{x > /}/.lastIndex && <template is="if" condition="ok">x</template>}`, with a line break before the `>` | a `>` that is the first on its line may end a tag, so no regular expression is read after it, with the same result. It was so before that PR for an `if` and for a loop with `as`; a loop without `as` stayed as it was |
| `{ok && <b a={/["]/.test(x)} > / {/["]/.test(x)}t</b> + "}" + ok ? <template is="if" condition="ok">x</template> : a / b} "`, with a space before the `>` that ends the tag | that `>` is read as "greater than", and the text after it as a regular expression that takes the `{`, with the same result. It was so before that PR for an `if` and for a loop with `as`; a loop without `as` stayed as it was |
| a regular expression with more than 200 parts, or with more than 200 in one `[ ]`, and a `}` in it, before a directive in the same JavaScript | it isn't read, with the same result. It was so before that PR for an `if` and for a loop with `as`; a loop without `as` stayed as it was. And sources made for it take long: 100 KB of nested `[=/[=/[` take 2 s. That is new with that PR |
| `<p>{'{{x}}'}</p>` | a `{{ }}` that stands inside a JavaScript string is converted too, without a diagnostic. It was so before that PR |
| `<p a={<i c={x > 1} style={{ b: 1 }}/>}/>`, `<p a={<i c="a>b" style={{ b: 1 }}/>}/>`, `<p a={() => 1} style = {{ b: 1 }}/>`, `<p a={<i style={{ b: 1 }}>x</i>}/>` | right, but with a diagnostic that isn't needed. New with that PR |

## `lower`

| Input | Result now |
|---|---|
| `{a ? <i/> : b ? <u/> : null}` | `<template is="if" condition="a"><i/> : b ? <u/></template>` |
| `{a ? <i/> : <u/>} t {b ? <p/> : null}` | all of it in one `if` |
| `{a && <p>{b && <b>x</b>}</p>}` | the outer `if` ends inside the `<p>`, and the diagnostic says that it was left as it is; with `{x}` in the inner `<b>` it only speaks of `{x}` |
| `{(a ? b : c) && <b class={d}>x</b>}`, `{(a ?? b) && <b class={d}>x</b>}`, `{a?.b && <b class={d}>x</b>}`, `{a === '?' && <b class={d}>x</b>}` | stays as it is, without a diagnostic, as with every `?` in the condition when the body has braces |
| `{/x-?/.test(a) && <p>{b && <b c={d > 1}/>}</p>}` | the inner `if` ends after the `</p>` |
| `<p style={ok ? {a: 1} : null}>x</p>`, `{f({a: 1})}` | `{a: 1}` becomes `{{ a: 1 }}` |
| `{a && <>x</>}` | the fragment stays in the template, and is there twice after `lift` |
| `{xs.map(x => <li>{f(x)}</li>)}` | the loop ends at the first `)}` in its body |
| `{a === "x" && <b onclick={f}>{c}</b>}`, `{/x/.test(a) && <b>{c}</b>}`, and every other condition that is refused | the outer braces stay, with a diagnostic, but what is in them is converted: `on:click` and `{{ c }}`. New with that PR; before it, the condition was written into the attribute, broken where it holds a `"`. Leave all of it as it is, or say in the message that only the outer braces are |
| `{a && <b>` 400 times | 60 ms, and about eight times as much for each doubling |

`lower` still works with patterns. Most of its rows go away if it reads its source once, as `lift` does since PR #8071.

## Done when

1. Each row has a named test in `we:blocks/__tests__/unit/renderers/crossStrategy.test.ts` that expects the right result, or the source unchanged with a diagnostic.
2. The random sources in that file also make texts with braces, elements without an end tag, lone quotes in the braces of an attribute, an `if` in an `if`, and choices with two branches, in both directions, and find no wrong result without a diagnostic.
3. The words after which a regular expression is read (`void`, `of`, `case`, `delete`, `new`, `instanceof`, `else`, `do`, `await`, `yield`, `throw`), `%`, and the longest number of its parts each have a test that fails without them.

## Acceptance-to-test mapping

Every planned case below belongs to `we:blocks/__tests__/unit/renderers/crossStrategy.test.ts` (file key `converter-tests`). L01–L24 identify the `lift` source rows above in order; D01–D10 identify the `lower` rows. Keep these identifiers when moving or repairing a row. A row's named case must parameterize **every** source listed in that row, including its described variants. The named test `backlog acceptance mappings cover every source row and boundary` checks identifier completeness and nonempty file, case and assertion fields whenever these cards change. Planned cases are requirements, not claims that implementation or mutation verification is complete.

| ID | File | Named case | Observable assertion |
|---|---|---|---|
| L01 | converter-tests | leaves malformed element boundaries with a diagnostic | Missing, void and mismatched ends produce valid equivalent JSX or byte-identical source plus a diagnostic. |
| L02 | converter-tests | preserves literal braces in template text | Each raw-brace source renders literal text or stays byte-identical with a diagnostic. |
| L03 | converter-tests | diagnoses HTML-only text and attribute spellings | Less-than text, bare attributes and at-sign names produce JSX or stay with a diagnostic. |
| L04 | converter-tests | diagnoses declarations raw style and dotted attributes | Each listed declaration, comment, style and attribute source produces JSX or stays with a diagnostic. |
| L05 | converter-tests | diagnoses uppercase directive spellings | Both capitalized spellings stay byte-identical with a diagnostic or render equivalently. |
| L06 | converter-tests | diagnoses keyed roots with invalid JSX names | Both mixed and hyphenated tag names stay with a diagnostic or compile equivalently. |
| L07 | converter-tests | preserves entities inside interpolated strings | Rendering is the decoded template text, or source stays with a diagnostic. |
| L08 | converter-tests | preserves separators in default-named loop bodies: %s | Multiple rows retain exact leading and trailing spaces, tabs and line endings; keyed siblings stay with a diagnostic. |
| L09 | converter-tests | false numeric template conditions render no text: %s | 0, -0, NaN and expressions yielding them render the empty string. |
| L10 | converter-tests | leaves page references in JSX attributes outside row scope | Named, default and older loop spellings retain page bindings or stay with a diagnostic. |
| L11 | converter-tests | leaves directives after regex braces in attribute code | A regex brace cannot expose a directive; whole source stays with a diagnostic. |
| L12 | converter-tests | leaves directives after division followed by a regex | Whole source stays with a diagnostic; regex braces cannot terminate the enclosing code. |
| L13 | converter-tests | leaves directives after lone regex quotes in attributes | Whole source stays with a diagnostic; quotes cannot change element pairing. |
| L14 | converter-tests | ignores closing tags inside JavaScript strings | A quoted closing tag cannot expose a directive; source stays with a diagnostic. |
| L15 | converter-tests | ignores closing tags inside comments after a colon | A colon before a line comment cannot expose its directive. |
| L16 | converter-tests | retains double slashes in nested element text | Text slashes cannot hide the closing element or expose a later directive. |
| L17 | converter-tests | retains text slashes inside attribute JSX elements | Nested text cannot hide the attribute end or expose a later directive. |
| L18 | converter-tests | ignores quotes in comments after every operator | A comment quote cannot hide an attribute end or expose a directive. |
| L19 | converter-tests | ignores fragment markers in regexes after division | A regex fragment marker cannot expose a directive. |
| L20 | converter-tests | reads regexes after greater-than at a line boundary | A greater-than operator at line start cannot expose a directive. |
| L21 | converter-tests | distinguishes spaced tag ends from greater-than operators | Spaces before a tag end cannot expose a directive through a false regex. |
| L22 | converter-tests | bounds regex reading without exposing directives | 199, 200 and 201 parts preserve code boundaries or leave the whole source with a diagnostic; long nested bracket inputs scale within the steady-time bound. |
| L23 | converter-tests | leaves template braces inside JavaScript strings | Literal double braces inside code remain byte-identical, with a diagnostic if unsupported. |
| L24 | converter-tests | accepts nested JSX attribute objects without false diagnostics | Every listed valid JSX attribute source compiles with equivalent behavior and no spurious diagnostic. |
| D01 | converter-tests | leaves chained ternary alternatives with a diagnostic | A second alternative cannot become template text; source stays or renders equivalently. |
| D02 | converter-tests | keeps adjacent ternary expressions separate | Adjacent choices render independently or stay byte-identical with a diagnostic. |
| D03 | converter-tests | pairs nested logical condition bodies | Both inner-body variants retain the correct outer boundary or stay with a diagnostic. |
| D04 | converter-tests | diagnoses refused conditions containing question marks | Every listed condition with a braced body stays byte-identical with a diagnostic. |
| D05 | converter-tests | pairs nested conditions after regex question marks | Inner condition cannot consume the outer closing element. |
| D06 | converter-tests | leaves object literals outside text interpolation | Style and call objects keep their JavaScript meaning or stay with a diagnostic. |
| D07 | converter-tests | round trips conditional fragments once | A fragment renders once after lower and lift, or source stays with a diagnostic. |
| D08 | converter-tests | pairs map bodies past nested calls | A call's closing parenthesis cannot terminate the loop body. |
| D09 | converter-tests | preserves refused markup expressions as a whole | Every refused condition stays byte-identical, or a diagnostic explicitly identifies any converted interior. |
| D10 | converter-tests | bounds unfinished lower conditionals | Four times the repeated unfinished input costs less than eight times the runtime above 50 ms, or a documented length fallback diagnoses it. |
| G01 | converter-tests | generated literal braces preserve meaning in %s | Parameterize lift and lower; rendered text is equivalent or refused source stays with a diagnostic. |
| G02 | converter-tests | generated missing element ends are diagnosed in %s | Parameterize lift and lower; no malformed JSX is silently accepted. |
| G03 | converter-tests | generated lone attribute quotes retain boundaries in %s | Parameterize lift and lower; every retained directive is byte-identical and diagnosed. |
| G04 | converter-tests | generated nested if bodies preserve truthiness in %s | Parameterize lift and lower; include 0 and NaN, and require template-equivalent rendering or unchanged diagnosed source. |
| G05 | converter-tests | generated two-branch choices preserve alternatives in %s | Parameterize lift and lower; each branch renders equivalently or source stays with a diagnostic. |
| R01 | converter-tests | reads a regex after void | A regex containing a brace cannot expose a directive; removing this prefix support fails the case. |
| R02 | converter-tests | reads a regex after of | Same code-boundary assertion for of. |
| R03 | converter-tests | reads a regex after case | Same code-boundary assertion for case. |
| R04 | converter-tests | reads a regex after delete | Same code-boundary assertion for delete. |
| R05 | converter-tests | reads a regex after new | Same code-boundary assertion for new. |
| R06 | converter-tests | reads a regex after instanceof | Same code-boundary assertion for instanceof. |
| R07 | converter-tests | reads a regex after else | Same code-boundary assertion for else. |
| R08 | converter-tests | reads a regex after do | Same code-boundary assertion for do. |
| R09 | converter-tests | reads a regex after await | Same code-boundary assertion for await. |
| R10 | converter-tests | reads a regex after yield | Same code-boundary assertion for yield. |
| R11 | converter-tests | reads a regex after throw | Same code-boundary assertion for throw. |
| R12 | converter-tests | reads a regex after the percent operator | A regex brace after percent cannot expose a directive; removing percent support fails the case. |
| R13 | converter-tests | reads regex part counts at the limit: %i | Counts 199 and 200 keep directives inside code; 201 stays as a whole with a diagnostic or is parsed correctly. |
| R14 | converter-tests | reads regex character-class counts at the limit: %i | Counts 199 and 200 inside a class keep directives inside code; 201 stays as a whole with a diagnostic or is parsed correctly. |

Before follow-up implementation, run the mapping-completeness case. At completion, verify the named cases exist, run them, and record the boundary mutations; a complete plan alone does not complete this card.

Additional prevention from the 2026-12-26 advisory is implemented in the same test file: `leaves prototype-setting object keys with a diagnostic: %s`, `leaves double-quoted and duplicate escaped prototype keys with a diagnostic`, `leaves a line break before an arrow with a diagnostic: %j`, and the steady-time cases `escaped quotes in {{ }} in a loop` and `escaped quotes in bind-text in a loop`. The expression-fuzz PARTS include `__proto__: `. The scoped mutation gate remains owed in card xj8s4q2.
