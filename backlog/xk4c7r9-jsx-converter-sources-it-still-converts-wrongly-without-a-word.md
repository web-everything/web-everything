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
| a loop around `{{@item.name}}, ` | the space after the comma is lost |
| an `if` whose condition is `0` or `NaN` | `{COND && BODY}` shows that number, where the page shows nothing |
| `<template type="for-each" items="rows as user"><p title={user.name}>x</p></template>` | the braces are kept, and their `user` is now the row, without a diagnostic; a template gives such braces no value. A loop without `as` whose body has a single brace beside the `{{ }}` of texts stays as it is, with a diagnostic, when it says `item` there or reads it without `@`; otherwise it is converted. A `{{ }}` that holds neither an expression nor a name counts as such a brace. A loop with `item="item"` and `title={item.x}` in its body was converted before that PR; now it stays, with the diagnostic |
| `<p>{'<template type="for-each" items="rows">' + item + '</template>'}</p>`, `<p>{'<template is="if" condition="ok">x</template>'}</p>` | template text that stands inside a JavaScript string is converted too, without a diagnostic. With `as`, `if` and `{{ }}` it was so before that PR; for a loop without `as` it is new |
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
3. The random tests also look at sources with a diagnostic: each of several parts comes out as it does alone, and in the round trip what is refused stays as it was written. Each is shown once with a converter broken on purpose.
