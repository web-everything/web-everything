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

| Input | Result now |
|---|---|
| `<br>`, `<p>x`, `<b>x</p>` | stays, and is no JSX |
| `<p>a {b} c</p>`, `<p>{</p>`, `<p>{{a}} }</p>` | braces in a text become code, or no JSX |
| `<p>a < b</p>`, `<a href=x>`, `<a @click="x">` | stays, and is no JSX |
| `<!DOCTYPE html>`, `<!-- a` without an end, `<style>.a{color:red}</style>`, `<p x.y="1">` | stays, and is no JSX |
| `BIND-TEXT`, `<TEMPLATE is="if">` in capitals | stays as it is |
| `<a:b.c>` or `<menu.sub-item>`, also in a loop, with or without a key | the name is kept, and a key stands right, but JSX has no such name; no diagnostic. The source is no JSX before it is converted either |
| `<b>{{ '&lt;' }}</b>` | `{'&lt;'}` shows `&lt;`, where the page shows `<` |
| a loop with a name around `{{@row.name}}, ` or `<b>x</b> `, or an `if` around `<b>x</b> ` | every space at the edge of the body is lost, without a diagnostic. It was so before that PR. A loop without a name and with such a space stays as it was, with a diagnostic |
| an `if` whose condition is `0` or `NaN` | `{COND && BODY}` shows that number, where the page shows nothing |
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
