---
bornAs: xk4c7r9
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

| Id and test | Input | Result now |
|---|---|---|
| `8780-L1` | `<br>`, `<p>x`, `<b>x</p>` | stays, and is no JSX |
| `8780-L2` | `<p>a {b} c</p>`, `<p>{</p>`, `<p>{{a}} }</p>` | braces in a text become code, or no JSX |
| `8780-L3` | `<p>a < b</p>`, `<a href=x>`, `<a @click="x">` | stays, and is no JSX |
| `8780-L4` | `<!DOCTYPE html>`, `<!-- a` without an end, `<style>.a{color:red}</style>`, `<p x.y="1">` | stays, and is no JSX |
| `8780-L5` | `BIND-TEXT`, `<TEMPLATE is="if">` in capitals | stays as it is |
| `8780-L6` | `<a:b.c>` or `<menu.sub-item>`, also in a loop, with or without a key | the name is kept, and a key stands right, but JSX has no such name; no diagnostic. The source is no JSX before it is converted either |
| `8780-L7` | `<b>{{ '&lt;' }}</b>` | `{'&lt;'}` shows `&lt;`, where the page shows `<` |
| `8780-L8` | `<template type="for-each" items="rows as user"><p title={user.name}>x</p></template>` | the braces are kept, and their `user` is now the row, without a diagnostic; a template gives such braces no value. A loop without `as` whose body has a single brace beside the `{{ }}` of texts stays as it is, with a diagnostic, when it says `item` there or reads it without `@`; otherwise it is converted. A `{{ }}` that holds neither an expression nor a name counts as such a brace. A loop with `item="item"` and `title={item.x}` in its body was converted before that PR; now it stays, with the diagnostic |
| `8780-L9` | `<b a={ok ? <i a={(x) => /}/}>t</i> : ok && <template is="if" condition="ok">x</template>}/>` | a `}` in a regular expression in the braces of an attribute ends the tag too early. When that tag stands in other braces, a directive after it there is converted, without a diagnostic, and the result is no JSX. It was so before that PR for an `if` and for a loop with `as`; a loop without `as` stayed as it was |
| `8780-L10` | `{[x / /}/, typeof <template is="if" condition="ok">x</template>]}` | after a division, a regular expression isn't read. A `}` in it ends the braces too early, and a directive after it in the JavaScript is converted without a diagnostic. It was so before that PR for an `if` and for a loop with `as`; a loop without `as` stayed as it was |
| `8780-L11` | `<div>{ok ? <div title={/'/.test(x)}>a</div> : <template is="if" condition="ok">x</template>}</div>` | a lone quote in a regular expression in the braces of an attribute hides the end of that tag. Its end tag is then paired with an element around it, and a directive after it in the JavaScript is converted without a diagnostic; the result is no JSX. It was so before that PR for an `if` and for a loop with `as`; a loop without `as` stayed as it was |
| `8780-L12` | `{f(<b>{'</b>'}</b>, <template is="if" condition="ok">x</template>)}` | a tag inside a JavaScript string is paired with the real ones, so a directive after it in the JavaScript is converted without a diagnostic, and the result is no JSX. It was so before that PR for an `if` and for a loop with `as`; a loop without `as` stayed as it was |
| `8780-L13` | `<div>{ok ? <div>a</div> ://no </div> here⏎ <template is="if" condition="ok">x</template>}</div>` | a `//` comment right after a `:` is taken for an address, so a tag or a brace in it counts, and a directive after it in the JavaScript is converted without a diagnostic; the result is no JSX. It was so before that PR for an `if` and for a loop with `as`; a loop without `as` stayed as it was |
| `8780-L14` | `<p>{f(<div>{/* this <div> is needed */} See //x.y/z</div>, {⏎ a: 1,⏎ }, <template is="if" condition="ok">x</template>)}</p>` | the `//` in the text is taken for a comment that hides the end tag, with the same result. It was so before that PR for an `if` and for a loop with `as`; a loop without `as` stayed as it was |
| `8780-L15` | `<div>{ok ? <div tip={<p>a // b</p>}>a</div> :⏎ <template is="if" condition="ok">x</template>}</div>` | a `//` in the text of an element in the braces of an attribute is taken for a comment, which hides the end of the tag. A directive after it in the JavaScript is converted without a diagnostic, and the result is no JSX. It was so before that PR for an `if` and for a loop with `as`; a loop without `as` stayed as it was |
| `8780-L16` | `<div>{ok ? <div title={x/* don't */}>a</div> : <template is="if" condition="ok">x</template>}</div>` | a comment in the braces of an attribute is only seen after a blank or one of `{ ( , ;`. After another sign a lone quote in it hides the end of that tag, a directive after it in the JavaScript is converted without a diagnostic, and the result is no JSX. It was so before that PR for an `if` and for a loop with `as`; a loop without `as` stayed as it was |
| `8780-L17` | `{x / /<>/ && <template is="if" condition="ok">x</template>}` | the same, for a `<>` in it begins a fragment. It was so before that PR for an `if` and for a loop with `as`; a loop without `as` stayed as it was |
| `8780-L18` | `{x > /}/.lastIndex && <template is="if" condition="ok">x</template>}`, with a line break before the `>` | a `>` that is the first on its line may end a tag, so no regular expression is read after it, with the same result. It was so before that PR for an `if` and for a loop with `as`; a loop without `as` stayed as it was |
| `8780-L19` | `{ok && <b a={/["]/.test(x)} > / {/["]/.test(x)}t</b> + "}" + ok ? <template is="if" condition="ok">x</template> : a / b} "`, with a space before the `>` that ends the tag | that `>` is read as "greater than", and the text after it as a regular expression that takes the `{`, with the same result. It was so before that PR for an `if` and for a loop with `as`; a loop without `as` stayed as it was |
| `8780-L21` | `<p a={<i c={x > 1} style={{ b: 1 }}/>}/>`, `<p a={<i c="a>b" style={{ b: 1 }}/>}/>`, `<p a={() => 1} style = {{ b: 1 }}/>`, `<p a={<i style={{ b: 1 }}>x</i>}/>` | right, but with a diagnostic that isn't needed. New with that PR |
| `8780-L22` | `{/* a */ /}/.test(x) && <template is="if" condition="ok">x</template>}` | a regular expression right after a comment isn't read. A `}` in it ends the braces too early, and a directive after it in the JavaScript is converted without a diagnostic. It was so before this change |
| `8780-L23` | `<p>{/{{x}}/.test(a)}</p>`, `<p>{/* {{x}} */ a}</p>` | the interpolation braces inside a JavaScript pattern or comment are changed without a diagnostic; reported by the advisory review of PR #8346 |

## `lower`

| Id and test | Input | Result now |
|---|---|---|
| `8780-W4` | `{(a ? b : c) && <b class={d}>x</b>}`, `{(a ?? b) && <b class={d}>x</b>}`, `{a?.b && <b class={d}>x</b>}`, `{a === '?' && <b class={d}>x</b>}` | stays as it is, without a diagnostic, as with every `?` in the condition when the body has braces |
| `8780-W7` | `{a && <>x</>}` | the fragment stays in the template, and is there twice after `lift` |
| `8780-W9` | `{a === "x" && <b onclick={f}>{c}</b>}`, and every other condition that is refused, with a named handler in it | the braces stay, with a diagnostic, but a named handler in them is still converted to `on:click`. Leave all of it as it is, or say so in the message |
| `8780-W10` | `{a && <b>` 400 times | stays as it is; 18 ms, and about eight times as much for each doubling |
| `8780-W11` | `<Suspense>{use("a")}<b/></Suspense>` | the quoted expression cannot stand unchanged inside the quoted `from` attribute. Share an attribute-expression writer with conditions that refuses double quotes, and test preservation with a diagnostic; reported by the advisory review of PR #8346 |

`lower` still works with patterns. Most of its rows go away if it reads its source once, as `lift` does since PR #8071.

## Stays as it is

| Id | Input | Why |
|---|---|---|
| `8780-N1` | a loop over something that is no list, `null` among them | `{rows.map(…)}` throws there, with a name for the row or without one. It is how a loop is written in JSX, and the source doesn't say what `rows` will hold. A check around it would be in every loop, and `lower` would no longer read it |
| `8780-N2` | an `if` whose condition is `0` or `NaN` | `{COND && BODY}` shows that number, where the page shows nothing. It is how an `if` is written in JSX, and `lower` reads that form |
| `8780-N3` | a loop with a key and a space beside its element | the key stands on the element, so a fragment around both would need a name that the page may not have. The loop stays, with the diagnostic `loop-loses-space` |
| `8780-N4` | a loop without a name and with a space at the edge of its body | it stays, with the diagnostic `loop-loses-space`, which says that a name makes it work |
| `8780-N5` | a path with a part that a row lacks, such as `{{@item.address.city}}` | `{item.address.city}` throws there, where the template writes nothing. The page shows the mistake at once, and `?.` in every path would make JSX that nobody writes |

## Done when

1. Each row above "Stays as it is" has a test whose name begins with the row's id, such as "8780-L1:", in `we:blocks/__tests__/unit/renderers/crossStrategy.test.ts` that expects the right result, or the source unchanged with a diagnostic.
2. The random sources in that file also make texts with braces, elements without an end tag, lone quotes in the braces of an attribute, an `if` in an `if`, and choices with two branches, in both directions, and find no wrong result without a diagnostic. Include `{{x}}` in every JavaScript context (string, comment, pattern, template literal), requiring unchanged source or a diagnostic.
3. The words after which a regular expression is read (`void`, `of`, `case`, `delete`, `new`, `instanceof`, `else`, `do`, `await`, `yield`, `throw`), and `%` each have a test that fails without them.
4. As proposed by card 8779, scoped mutation checks must tie each ownership guard to a named failing test. PR #8346's repair adds cases for conditions and resources inside JavaScript and for a dollar-prefixed keyed loop alias. A shared regular-expression escape helper and a lint rule for variables passed to `new RegExp` should keep that escaping covered.
