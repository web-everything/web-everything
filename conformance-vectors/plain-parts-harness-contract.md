# Plain parts: how to grade an implementation

Suites: `badge.vectors.ts`, `card.vectors.ts`, `progress.vectors.ts`, `meter.vectors.ts`, `disclosure.vectors.ts`.
The words come from the block pages. A vector asks only for what a reader or a page can observe, and for the
`data-piece` and `data-missing` names that the pages give. It never asks for class names or a markup shape.

Not graded: what a host has to do. Where no rule makes the part draw the reading in words, the host has them
beside the part (PG-3). The vectors build one part alone, so they say nothing about those words. The same holds
for PG-6, MT-6 and the page duties of the rules for plain parts.

## Steps

- `render`: build one part (`part` names it where one suite covers two, as `card` and `section-card`) with
  `attributes` (attribute name to text), and as content `text` or `children` (a list of `{ element, text }`, or
  `{ text }` alone). Set everything before the element is connected. Build it the way a host would (the tag, or a
  factory), and wait until it is drawn. The page's language is `en`, so that numbers are written with the digits 0 to 9; a part
  that writes them otherwise in another language is not at fault. Several `render` steps build several parts in the same tree, in order.
- `activate`: act on the control of the last part built. `with` is `click`, `Enter` or `Space`.

## What a driver returns

Each name in `observeVia` is a key of `expect`. The driver returns one value for it, and the judge compares that
value with the expected one (`exact`, or `deep-equal` for the heading and the lists). The driver gets the vector, so it knows which entries,
role or texts to look for. It returns one of them only after reading the part, and for every other key it returns what it read, never a value from `expect`. Prove the driver before its results are used: for each key, one sample that breaks that key MUST fail. Every key is read on the last part built. "The part" is the element that was built
and all that is in it. For a key that was not asked for, or before a part is built, the driver returns nothing.

**Lists.** The driver returns the expected entries that hold, in the expected list's order.

| Key | An entry holds when |
|---|---|
| `text` | the visible text of the part contains it |
| `textInOrder` | the visible text contains it after the entry before (stop at the first that does not) |
| `noText` | the visible text does not contain it |
| `nameHas` | the accessible name contains it |
| `nameInOrder` | the accessible name contains it after the entry before (stop at the first that does not) |
| `nameLacks` | the accessible name does not contain it |
| `valueTextHas` | the text that assistive technology gets for the value contains it |
| `pieces` | the part has a piece of this `data-piece` name; for the piece named after the part itself (`badge`, `card` and so on), only when the outermost element that the part draws carries it |
| `pieceWords` | that piece has visible text |
| `hiddenFromAt` | that piece is hidden from assistive technology |
| `noElement` | the part contains no element of this tag name |

Words that are hidden from sight only are not visible text. They can still be part of the accessible name.

**Two lists of their own.** `expandedEach` returns, for every part built and in order, whether it is open.
`missingWords` returns the given texts when the piece with `data-missing` says something in words other than
them, and an empty list when it does not. The piece need not show the given texts: for a part that says only that the
value is not readable, the driver returns them too.

**Single values.**

| Key | The driver returns |
|---|---|
| `role` | the expected role when an element of the part has it (given or implicit), else `null` |
| `noRole` | the expected role when no element of the part has it, else `null` |
| `anyRole` | the first role in the part, given or implicit, other than `generic`, `none` and `presentation`; `null`: none |
| `name` | the accessible name of the element with the role (of the control for a disclosure) |
| `named` | whether that name is not empty |
| `valueNow`, `valueMax` | the value and the maximum reported to assistive technology; `null`: none |
| `noNativeValue` | whether the native bar has no `value` attribute |
| `valueText` | the text that assistive technology gets for the value |
| `partWords` | whether the visible text says something besides the `label` given to the part |
| `contentText` | the visible text of the part outside its control, without spaces at the ends |
| `drawn` | whether anything of the part is seen |
| `heading` | `{ level, text }` of the first heading in the part, or `null` |
| `noHeading` | whether the part has no heading |
| `noTooltip` | whether neither the part's own tag nor any element in it has a `title` attribute |
| `expanded` | whether the content is open |
| `focused` | `control` when the focus is on the control, else `null` |
| `tone` | the `data-tone` of the outermost piece |
| `missing` | the `data-missing` of the piece that carries one, or `null` |

**Not graded.** Whether the part's own words mean the right thing (`partWords`, `missingWords`, `pieceWords`): they depend
on the page's language, so a person has to read them. A result of these suites does not say that they were read.

Ask for the role of each element by itself. A query on an element that the accessibility tree ignores can return
nothing, although an element inside it has a role.

A runner with a simulated DOM MAY not be able to see a role set through `ElementInternals`, or the native
behaviour of `details`. Grade those vectors in a real browser and report them as not run elsewhere.

## On another platform

The keys below are read from the web's tags, attributes, roles and `data-` names. **Only the web can grade them:**
`role`, `noRole`, `anyRole`, `noElement`, `noNativeValue`, `noTooltip`, `pieces`, `pieceWords`, `hiddenFromAt`,
`tone`, `missing` and `missingWords`.

A driver on another platform grades the other keys from what its reader gets and maps `attributes` to the inputs
of its own part. Where a key speaks of "the element with the role", it means the element that a screen reader
stops on for the part.

Some things a platform may not have:

- A key that it does not report is not graded either, for example `valueNow` where a value is only text, or
  `heading` where a heading has no level.
- A vector with an `Enter` or `Space` step needs a keyboard, and `focused` needs a focus. Without them such a
  vector MAY be reported as not run.

The runner takes the keys that are not graded out of `observeVia` and `expect` before it judges, and reports them.
A result with keys not graded does not say that the part passes the vector. A vector with no key left is not graded.
On another platform these are at least `card/heading/no-tooltip`, `disclosure/count/unreadable` and
`disclosure/empty/says-so`; a person checks what the last two ask. The rules on the block pages still hold for
what is not graded.

## Running them against an implementation

The implementation writes one binding: `dispatch` maps `render` to its tag or factory and `activate` to the
input, and `observe` returns the values above. A runner then drives each vector of the five suites and judges
it. A JavaScript implementation imports the suites from `@webeverything/conformance-vectors`. Any other language
reads `plain-parts.vectors.json`, which holds the same five suites as plain data. The TypeScript files are the
source: after a change there, run `pnpm run gen:plain-parts-vectors`. A test fails when the file is out of date.
