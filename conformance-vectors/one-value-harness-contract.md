# `one-value` cases: how to grade

The cases are in `one-value.vectors.json`. They test the Web Expressions Expression Parser Protocol. They use only
what can be seen from outside, so an implementation in any language can run them.

A green test run in this repository proves nothing about any implementation: it grades only the small model in
`__tests__/one-value.fixture.ts`. To claim the rules, run the cases against your own build.

## Rules

- **list** - The parse result holds every expression that was parsed, in the order of the text. Its `queries` list every
  path that is read, and every magic name, in any order and once or more.
- **combine** - A result that builds on the expression before it, such as a pipe, says so and takes that one's place.
  A result that does not say so is a further expression.
- **refuse** - A place that needs one value (text in `{{…}}`, a bound attribute, `subscribe`, an argument, an event's
  action) takes it only when all of the text was read (`success` true, nothing left over) and exactly one expression
  came out. Otherwise it writes nothing, runs nothing and reports an error that names the text. It never takes the
  first or the last. An empty text writes nothing and is no error.
- **words** - `condition`, `match`, `items` and `key` read a path themselves. A path is an optional `@`, then steps with
  `.` between them, each of ASCII letters, digits, `_` or `-`. Anything else in the place of a path is refused in the
  same way, so `flag other`, `flag,other`, `$ready`, `café` and `a..b` are refused. An empty `key` counts as no `key`. `condition` may start with `!`, and a refused condition shows
  nothing, with `!` or without. `items` keeps `as name`, and the name is one step of a path.

A server renderer of the `type=` directives refuses the same texts. There a refusal gives no output at all: see
`webdirectives-ssr-harness-contract.md`.

## Steps

The state is one context, named `state`, and it is the default one.

| Step | What the harness does |
|---|---|
| `provideContext` | puts the entries of `value` in the state |
| `provideFilter` | defines the pipe filter `name`, which gives the value as text: in capitals when `transform` is `toUpperCase`, with `x` added at its end when it is `appendX` |
| `provideHandler` | defines the action `name`, and records each call with its arguments |
| `parse` | parses `text` with the value, pipe and call parsers |
| `showText` | shows `text` as `{{text}}` |
| `bindAttribute` | binds an attribute to `text` |
| `subscribe` | subscribes to `text` |
| `setState` | changes one entry of the state |
| `bindEvent`, `fireEvent` | gives an event the action `text`, then fires the event |
| `condition` | uses `text` as the `condition` of an `if` |
| `match` | uses `text` as the `match` of a `switch` with the cases `cases` and a default |
| `items` | uses `text` as the `items` of a `for-each`, and `key`, when the step has one, as its `key` |

## Keys

| Key | Meaning |
|---|---|
| `values` | the value of each expression in the parse result, in order |
| `success` | the parse result's `success` |
| `queries` | the queries of the parse result: a context query written as the context name, a space and the path, a magic query as `$` and its name; sorted, repeats dropped. A bare path reads the context `state`, an action `handlers`, a filter `filters` |
| `written` | the text shown, or the attribute's value; `null` when the attribute was not written |
| `received` | the values that the subscriber got after it subscribed |
| `calls` | the actions that ran, with their arguments |
| `shown` | whether the content of the `if` is shown |
| `chosen` | the case that is shown, `default`, or `null` for none |
| `items`, `name` | the items that are drawn, and the name after `as` |
| `error` | `null`: no error was reported. A text: an error was reported, and its message contains that text |

How an error is reported (an event, a log, a returned value) is the implementation's choice.

No case asks for the error that a consumer SHOULD report when an expression has no `evaluate()`.

## Faulty samples

`__tests__/one-value.fixture.ts` holds a reference model and these faulty samples of it. Each sample MUST fail the
cases of its line, and no other.

| Faulty sample | Rule | Cases |
|---|---|---|
| keeps only the last expression | list | `parse/two-expressions-in-order` `parse/pipe-takes-only-the-place-before-it` `parse/expression-after-a-pipe` `text/two-refused` `text/pipe-then-more-refused` `attribute/two-refused` `subscribe/two-refused` `event/two-actions-refused` `argument/two-refused` `argument/second-refused` `text/two-lines-refused` |
| puts the list in reverse order | list | `parse/two-expressions-in-order` `parse/pipe-takes-only-the-place-before-it` `parse/expression-after-a-pipe` |
| lists nothing when there is only one | list | `parse/one-expression` `parse/pipe-takes-the-place` `parse/text-left-over` |
| adds a pipe as a further expression | combine | `parse/pipe-takes-the-place` `parse/pipe-takes-only-the-place-before-it` `parse/expression-after-a-pipe` `text/pipe-is-one-value` `text/two-pipes-are-one-value` `attribute/pipe-is-one-value` |
| lets a pipe replace the whole list | combine | `parse/pipe-takes-only-the-place-before-it` |
| takes the first value in a text | refuse | `text/text-left-over-refused` `text/two-refused` `text/pipe-then-more-refused` `text/two-lines-refused` |
| takes the last value in an attribute | refuse | `attribute/two-refused` `attribute/text-left-over-refused` |
| subscribes to the last value | refuse | `subscribe/two-refused` `subscribe/text-left-over-refused` |
| runs the first action | refuse | `event/text-left-over-refused` `event/two-actions-refused` |
| runs every action | refuse | `event/text-left-over-refused` `event/two-actions-refused` |
| takes the first of an argument | refuse | `argument/text-left-over-refused` `argument/two-refused` `argument/second-refused` |
| counts only the list | refuse | `text/text-left-over-refused` `event/text-left-over-refused` `argument/text-left-over-refused` `attribute/text-left-over-refused` `subscribe/text-left-over-refused` |
| refuses without reporting | refuse | `text/text-left-over-refused` `event/text-left-over-refused` `argument/text-left-over-refused` `text/two-refused` `text/pipe-then-more-refused` `attribute/two-refused` `subscribe/two-refused` `event/two-actions-refused` `argument/two-refused` `condition/two-refused` `match/two-refused` `items/two-refused` `items/two-before-as-refused` `attribute/text-left-over-refused` `subscribe/text-left-over-refused` `condition/negated-two-refused` `condition/comma-refused` `match/comma-refused` `items/semicolon-refused` `items/key-two-paths-refused` `argument/second-refused` `text/two-lines-refused` `items/name-with-a-dot-refused` `condition/dollar-refused` `condition/letter-outside-ascii-refused` `condition/empty-step-refused` `items/name-with-a-dollar-refused` `items/key-with-a-dollar-refused` |
| reports an error that does not name the text | refuse | `text/text-left-over-refused` `event/text-left-over-refused` `argument/text-left-over-refused` `text/two-refused` `text/pipe-then-more-refused` `attribute/two-refused` `subscribe/two-refused` `event/two-actions-refused` `argument/two-refused` `condition/two-refused` `match/two-refused` `items/two-refused` `items/two-before-as-refused` `attribute/text-left-over-refused` `subscribe/text-left-over-refused` `condition/negated-two-refused` `condition/comma-refused` `match/comma-refused` `items/semicolon-refused` `items/key-two-paths-refused` `argument/second-refused` `text/two-lines-refused` `items/name-with-a-dot-refused` `condition/dollar-refused` `condition/letter-outside-ascii-refused` `condition/empty-step-refused` `items/name-with-a-dollar-refused` `items/key-with-a-dollar-refused` |
| reports and writes the last anyway | refuse | `text/text-left-over-refused` `event/text-left-over-refused` `text/two-refused` `text/pipe-then-more-refused` `attribute/two-refused` `subscribe/two-refused` `event/two-actions-refused` `condition/two-refused` `match/two-refused` `items/two-refused` `items/two-before-as-refused` `attribute/text-left-over-refused` `subscribe/text-left-over-refused` `match/comma-refused` `items/semicolon-refused` `items/key-two-paths-refused` `text/two-lines-refused` `condition/dollar-refused` `condition/letter-outside-ascii-refused` `condition/empty-step-refused` `items/key-with-a-dollar-refused` |
| refuses every text with a space | refuse | `text/pipe-is-one-value` `event/two-arguments` `items/path-as-name` `text/two-pipes-are-one-value` `attribute/pipe-is-one-value` `text/space-at-the-ends` `items/name-with-a-hyphen` `items/key-with-a-dollar-refused` |
| refuses every text | refuse | `text/one-value` `text/pipe-is-one-value` `attribute/one-value` `subscribe/one-value` `event/one-action` `event/two-arguments` `condition/one-path` `condition/negated-path` `match/one-path` `items/one-path` `items/path-as-name` `items/key-two-paths-refused` `text/two-pipes-are-one-value` `attribute/pipe-is-one-value` `text/space-at-the-ends` `text/empty` `condition/empty` `condition/step-with-a-hyphen` `items/name-with-a-hyphen` `items/empty-key` `match/empty` `items/key-with-a-dollar-refused` |
| reads only the first word of a condition | words | `condition/two-refused` `condition/negated-two-refused` `condition/comma-refused` `condition/dollar-refused` `condition/letter-outside-ascii-refused` `condition/empty-step-refused` |
| reads a condition as one name | words | `condition/two-refused` `condition/negated-two-refused` `condition/comma-refused` `condition/dollar-refused` `condition/letter-outside-ascii-refused` `condition/empty-step-refused` |
| reads a match as one name | words | `match/two-refused` `match/comma-refused` `match/empty` |
| reads only the first word of items | words | `items/two-refused` `items/two-before-as-refused` `items/semicolon-refused` |
| drops the name after as | words | `items/path-as-name` `items/name-with-a-hyphen` |
| counts only the list in an attribute | refuse | `attribute/text-left-over-refused` |
| counts only the list in a subscription | refuse | `subscribe/text-left-over-refused` |
| shows a refused condition that starts with ! | words | `condition/negated-two-refused` |
| checks only the first argument | refuse | `argument/second-refused` |
| lets only the first pipe of a chain take the place | combine | `text/two-pipes-are-one-value` |
| counts a pipe in an attribute as two | refuse | `attribute/pipe-is-one-value` |
| refuses space at the ends | refuse | `text/space-at-the-ends` |
| takes two expressions on two lines | refuse | `text/two-lines-refused` |
| reports an empty text | refuse | `text/empty` `condition/empty` `match/empty` |
| takes any text without a space as one path | words | `condition/comma-refused` `match/comma-refused` `items/semicolon-refused` `condition/dollar-refused` `condition/letter-outside-ascii-refused` `condition/empty-step-refused` `items/key-with-a-dollar-refused` |
| refuses a path step with - | words | `condition/step-with-a-hyphen` |
| does not check key | words | `items/key-two-paths-refused` `items/key-with-a-dollar-refused` |
| refuses a name with - | words | `items/name-with-a-hyphen` |
| takes any word as the name after as | words | `items/name-with-a-dot-refused` `items/name-with-a-dollar-refused` |
| takes $ in a path | words | `condition/dollar-refused` `items/key-with-a-dollar-refused` |
| takes letters outside ASCII in a path | words | `condition/letter-outside-ascii-refused` |
| takes an empty step in a path | words | `condition/empty-step-refused` |
| refuses an empty key | words | `items/empty-key` |
| shows the default for an empty match | words | `match/empty` |
| takes $ in the name after as | words | `items/name-with-a-dollar-refused` |
| takes $ in key | words | `items/key-with-a-dollar-refused` |
| lists one path for each context | list | `parse/every-path-is-listed` |
| leaves out the paths of the arguments | list | `parse/every-path-is-listed` `parse/magic-name-is-listed` |
| leaves magic names out of the queries | list | `parse/magic-name-is-listed` |
| lists only the filter for a pipe | list | `parse/pipe-takes-the-place` |
| skips a pipe that follows a pipe | combine | `text/two-pipes-are-one-value` |
| reports and subscribes to the first anyway | refuse | `subscribe/two-refused` `subscribe/text-left-over-refused` |
| refuses a filter used twice in a chain | combine | `text/two-pipes-are-one-value` |
