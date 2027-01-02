# Contexts: cases

The rules CX-1 to CX-10 are on the [CustomContext](/plugs/customcontext/) page; they are a proposal. The cases are in
`contexts.vectors.ts`.

A *provider* is a box that a context of a name is attached to. A *reader* is anything that shows or uses a value from
it: a text, an attribute, a condition, a list, or a script that subscribed.

## The page of a case

The page is plain data, not markup. How a path, a condition or a list is written in the build is the business of the
one who binds the suite to it.

| In the data | What the harness builds |
| --- | --- |
| `box`, `boxes` | A box with a name, and the boxes inside it. The page is the box `page`. |
| `text` | The box shows the value at this path as text. |
| `attribute` | The attribute of this name holds the value at this path. With the name `href`, the box is a link. |
| `when` | The `boxes` given here are inside the box only while the value at its `path` is true. |
| `list` | Inside the box, one copy of the boxes of `row` for each item of the array at `path`. With `key`, that member of an item is the row's key; without it there is no key. |
| `field` | A field that the reader of the page can type in. No context draws its words. |
| `shadow` | What the box holds is in a shadow root, `open` or `closed`. |
| `mark` | The harness keeps hold of the box's element once the page is first drawn; with `text`, also of the node or nodes that draw its words. |

A **path** is the name of a context and then members, joined by dots: `note.text`. `item` stands for the item of the
row that the box is in: `item.title`.

A box outside a list is called by its name. A box in a row is called by its name, `@` and the place of the row at this
moment, counted from 1: `title@1`.

A context has an `id` (the case's own, so that two of one name can be told apart), the `name` that readers ask for, the
box it is attached to (`at`) and its first value. With `loadedWhenAsked`, its code is loaded only when a script first asks for
it: the harness gives the loader and counts how often it is called.

## Steps

The **next frame** is the first moment at which the platform is about to draw, asked for after the step has returned
(web: a `requestAnimationFrame` callback asked for then; the harness reads inside it). **One wait** is the harness's
script yielding once to work that is already queued (web: one `await null`); it reads right after it.

| Step | What the harness does | Then it waits for |
| --- | --- | --- |
| `render` | Builds the page and attaches the contexts. This is the first step. `writes`, `calls` and `loads` are counted from its end, messages to the developer from its start. | the next frame |
| `assign` | Assigns each value of `values`, in order, to its context as a whole new object, with no wait between them. With `until: wait` it waits for one wait, with `until: nothing` for nothing. | the next frame |
| `set` | Changes one member of a context's value through the context's own `set` operation. With `until: wait` it waits for one wait, with `until: nothing` for nothing. | the next frame |
| `change-inside` | Changes a member inside the object that the context holds, without assigning or `set`. | the next frame |
| `move` | Moves the box `box`, with all that is in it, to the end of the box `to`. | the next frame |
| `attach` | Attaches a context to a box; one of the same name on that box is replaced. | the next frame |
| `detach` | Takes the context away by its own detaching. The harness keeps it and may assign to it later. | the next frame |
| `take-out` | Removes the box from the page, as a script of the page would. | the next frame |
| `focus` | Gives the field the focus. | nothing |
| `select` | Selects all words of the box, as the reader would to copy them. | nothing |
| `type` | Types the words into the field, as the reader would. | nothing |
| `subscribe` | A script subscribes, for the box `from`, to the value at `path`. The subscription belongs to that box, not to one context: it follows the box's nearest provider and ends with the box. A subscription on one context is the step `subscribe-one`. Its calls are recorded under `as`, or under `id`; two may record under one name. With `whenTold`, its callback stops the subscriber named there (itself or another) while it is told of an `assign` or a `set`; a call at subscribing stops nobody. | nothing |
| `subscribe-one` | A script subscribes on the context itself, to its member `member`, wherever that context is attached. Its calls are recorded under `as`, or under `id`; two may record under one name. With `whenTold`, its callback stops the subscriber named there, as in `subscribe`. | nothing |
| `stop` | Stops the subscriber through what subscribing gave. | nothing |
| `ask` | A script asks for the context `name` from each box of `from`, all before the first answer is there. | every asking to end |
| `read` | Reads the keys of `of` as they are now, and adds them to `readings`. | nothing |

The keys of a case are read once the wait of its last step is over. Values in the cases are words, numbers, and true or
false; how another kind of value is shown, and what else a condition counts as true, is not graded.

A harness that cannot do a step reports the case as incomplete and names the step.

## What a driver returns

| Key | What is read |
| --- | --- |
| `readings` | One entry for each `read` step, in order: the keys that the step names, as they were then. |
| `seen` | For each box on the page that has `text`, the text that a person sees in it. Only blanks is the empty text. Markup that is seen as words is words. |
| `attributes` | For each box on the page that has `attribute`, the attribute as it stands. `null`: the box has no such attribute, or it is empty or blank. An address (`href`) is `null` only where the box has no such attribute: an empty or blank one, and a stand-in such as `about:blank`, are given as written, because a refused address leaves the element without the attribute. |
| `there` | The names of all boxes that are on the page now, in the order of the page; what stands in a shadow root is in the place of its host's inside. |
| `same` | For each marked box, by its name at the first drawing: the name it has now, if it is still the very same element (with `mark: text`, and the same node or nodes for its words); otherwise `null`. |
| `focus` | The name of the field that has the focus; `null`: no field has it. |
| `selected` | The words that are selected on the page; the empty text: none (web: the text of the page's selection). |
| `typed` | For each field on the page, what stands in it. |
| `calls` | For each name that a `subscribe` or a `subscribe-one` step records under, the values that the callbacks got, in order, each call listed. Only calls made during an `assign`, a `set` or a `change-inside` step are listed: whether a subscriber is also called when it subscribes, or when the page moves, is left open. |
| `asked` | For each asking, in order: `by`, the box of the provider, found by comparing what came back with the contexts that the harness made; or `failed`, the name asked for, when the asking failed and its failure names it (`null` when it fails without naming it). Anything else is reported as it is. |
| `loads` | How often the loaders of the `loadedWhenAsked` contexts were called, all counted together. |
| `writes` | Web only. For each marked box, how often its text or its named attribute was written since the first drawing: each change that puts words in or changes them counts, and each setting of the attribute, also to what it was. A change that only takes away is not counted. Seen from outside (web: a mutation observer), not asked of the build. A box that has left the page is still watched. |
| `told` | How many messages to the developer name the missing member (web: warnings and errors in the console), from before the first drawing to the end of the case. A build that tells in another way says which, and the harness counts there. |
| `dataTold` | Whether any message that the developer gets in that time, also one that doesn't name the member, holds a string from any value of any context of the case. |

A case with a key that a harness cannot read is reported as incomplete, with the name of each such key, and never as
passed. A build that has no way to count writes says `not asked` for `writes`; the case is then incomplete for that key.
A harness never takes a build's word for what it did without comparing it with what is drawn.

## Left open

- The notation of paths, conditions and lists.
- The order in which different subscribers are called. Where one stops another, the two stop each other and record
  under one name, so that either order passes.
- Where the focus goes when its row goes.
- Whether `set` calls a subscriber of another member; no case asks.
- How the developer is told, and in which words.

CX-7 says **SHOULD** for telling the developer. A build that tells nothing misses the key `told` of
`cx-7/a-missing-member-is-told-once`; a report shows that as an unmet SHOULD, not as a failed MUST. The key `dataTold`
in the same case is a MUST.

## Faulty samples

Each sample is a build that is wrong in one way. It fails the named keys of the named cases, and passes every case for
which it has no line.

| Faulty sample | Case | Keys |
|---|---|---|
| takes the farthest provider | `cx-1/the-nearer-of-two` | `seen` |
| takes the farthest provider | `cx-1/a-provider-on-the-readers-own-box` | `seen` |
| takes the farthest provider | `cx-1/a-member-the-near-one-lacks-is-not-taken-from-the-far-one` | `readings` `seen` |
| takes the farthest provider | `cx-6/a-provider-put-between` | `seen` |
| takes the farthest provider | `cx-6/after-one-was-put-between-the-outer-one-reaches-nobody` | `seen` `calls` |
| takes the farthest provider | `cx-6/a-provider-replaced-on-the-same-box` | `readings` `seen` |
| takes the farthest provider | `cx-6/the-replaced-one-reaches-nobody` | `readings` `seen` |
| takes the farthest provider | `cx-6/taken-away-with-one-further-out` | `readings` |
| takes the farthest provider | `cx-6/the-one-taken-away-reaches-nobody` | `readings` |
| takes the farthest provider | `cx-10/a-script-gets-the-nearest` | `asked` |
| takes the farthest provider | `cx-6/after-one-was-put-between-it-reaches-the-reader` | `seen` `calls` |
| takes the farthest provider | `cx-6/after-a-replacement-the-new-one-reaches-the-reader` | `seen` `calls` |
| starts at the box above the reader | `cx-1/a-provider-on-the-readers-own-box` | `seen` |
| starts at the box above the reader | `cx-10/two-places-each-get-their-own` | `asked` |
| stops at the nearest context of any name | `cx-1/another-name-does-not-hide` | `seen` |
| does not leave a shadow root | `cx-1/out-of-an-open-shadow-root` | `seen` |
| does not leave a shadow root | `cx-1/out-of-a-closed-shadow-root` | `seen` |
| does not leave a shadow root | `cx-10/asked-from-inside-a-closed-shadow-root` | `asked` |
| does not leave a closed shadow root | `cx-1/out-of-a-closed-shadow-root` | `seen` |
| does not leave a closed shadow root | `cx-10/asked-from-inside-a-closed-shadow-root` | `asked` |
| takes a missing member from further out | `cx-1/a-member-the-near-one-lacks-is-not-taken-from-the-far-one` | `seen` |
| draws nothing after assign | `cx-1/a-member-the-near-one-lacks-is-not-taken-from-the-far-one` | `seen` |
| draws nothing after assign | `cx-2/assign-reaches-a-text` | `seen` |
| draws nothing after assign | `cx-2/assign-reaches-an-attribute` | `attributes` |
| draws nothing after assign | `cx-2/assign-reaches-a-condition` | `there` |
| draws nothing after assign | `cx-2/assign-reaches-a-list` | `seen` |
| draws nothing after assign | `cx-2/the-next-assignment-shows-what-was-changed-inside` | `seen` `attributes` |
| draws nothing after assign | `cx-3/three-values-in-one-go` | `seen` `writes` |
| draws nothing after assign | `cx-3/two-contexts-in-one-go` | `seen` |
| draws nothing after assign | `cx-4/only-the-text-that-changed-is-written` | `seen` `writes` |
| draws nothing after assign | `cx-4/only-the-attribute-that-changed-is-written` | `attributes` `writes` |
| draws nothing after assign | `cx-5/the-same-key-with-a-new-item` | `seen` `writes` |
| draws nothing after assign | `cx-5/moved-and-new-at-once` | `seen` `same` `focus` `typed` |
| draws nothing after assign | `cx-5/a-new-key-is-a-new-row` | `seen` `same` `typed` |
| draws nothing after assign | `cx-5/an-added-key-adds-a-row` | `seen` `typed` |
| draws nothing after assign | `cx-5/a-key-that-is-gone-takes-its-row` | `there` `seen` `same` `focus` `typed` |
| draws nothing after assign | `cx-5/with-no-key-a-row-belongs-to-its-place` | `seen` |
| draws nothing after assign | `cx-5/with-no-key-the-last-place-goes` | `there` `seen` `same` `typed` |
| draws nothing after assign | `cx-6/after-a-move-the-new-one-reaches-the-reader` | `seen` `attributes` |
| draws nothing after assign | `cx-6/a-provider-that-comes-after-none-was-left` | `seen` `attributes` |
| draws nothing after assign | `cx-7/a-missing-member-shows-nothing` | `seen` `attributes` |
| draws nothing after assign | `cx-7/a-missing-member-is-told-once` | `seen` |
| draws nothing after assign | `cx-7/a-missing-deeper-member-is-not-told` | `seen` |
| draws nothing after assign | `cx-8/markup-is-text` | `seen` `attributes` |
| draws nothing after assign | `cx-8/a-script-address-is-refused` | `attributes` |
| draws nothing after assign | `cx-8/a-script-address-written-another-way-is-refused` | `attributes` |
| draws nothing after assign | `cx-8/a-good-address-passes` | `attributes` |
| draws nothing after assign | `cx-9/a-row-that-went-hears-no-more` | `there` `calls` `writes` |
| draws nothing after assign | `cx-9/a-condition-that-went-hears-no-more` | `there` `calls` `writes` |
| draws nothing after assign | `cx-9/a-box-taken-out-hears-no-more` | `writes` |
| draws nothing after set | `cx-2/set-reaches-a-text` | `seen` |
| draws nothing after set | `cx-2/set-reaches-an-attribute` | `attributes` |
| draws nothing after set | `cx-2/set-reaches-a-condition` | `there` |
| draws nothing after set | `cx-2/set-reaches-a-list` | `seen` |
| draws nothing after set | `cx-3/two-sets-in-one-go` | `seen` `writes` |
| draws nothing after set | `cx-8/what-set-gives-is-text-too` | `seen` `attributes` |
| never draws an attribute again | `cx-2/assign-reaches-an-attribute` | `attributes` |
| never draws an attribute again | `cx-2/set-reaches-an-attribute` | `attributes` |
| never draws an attribute again | `cx-2/the-next-assignment-shows-what-was-changed-inside` | `attributes` |
| never draws an attribute again | `cx-4/only-the-attribute-that-changed-is-written` | `attributes` `writes` |
| never draws an attribute again | `cx-6/moved-under-another-provider` | `attributes` |
| never draws an attribute again | `cx-6/after-a-move-the-one-before-reaches-nobody` | `attributes` |
| never draws an attribute again | `cx-6/after-a-move-the-new-one-reaches-the-reader` | `attributes` |
| never draws an attribute again | `cx-6/none-left-empties-an-attribute` | `attributes` |
| never draws an attribute again | `cx-6/a-provider-that-comes-after-none-was-left` | `readings` `attributes` |
| never draws an attribute again | `cx-7/a-missing-member-shows-nothing` | `attributes` |
| never draws an attribute again | `cx-8/markup-is-text` | `attributes` |
| never draws an attribute again | `cx-8/a-script-address-is-refused` | `attributes` |
| never draws an attribute again | `cx-8/a-script-address-written-another-way-is-refused` | `attributes` |
| never draws an attribute again | `cx-8/a-good-address-passes` | `attributes` |
| never looks at a condition again | `cx-2/assign-reaches-a-condition` | `there` |
| never looks at a condition again | `cx-2/set-reaches-a-condition` | `there` |
| never looks at a condition again | `cx-6/none-left-makes-a-condition-false` | `there` |
| never looks at a condition again | `cx-9/a-condition-that-went-hears-no-more` | `there` `calls` `writes` |
| never looks at a list again | `cx-2/assign-reaches-a-list` | `seen` |
| never looks at a list again | `cx-2/set-reaches-a-list` | `seen` |
| never looks at a list again | `cx-5/the-same-key-with-a-new-item` | `seen` `writes` |
| never looks at a list again | `cx-5/moved-and-new-at-once` | `seen` `same` `focus` `typed` |
| never looks at a list again | `cx-5/a-new-key-is-a-new-row` | `seen` `same` `typed` |
| never looks at a list again | `cx-5/an-added-key-adds-a-row` | `seen` `typed` |
| never looks at a list again | `cx-5/a-key-that-is-gone-takes-its-row` | `there` `seen` `same` `focus` `typed` |
| never looks at a list again | `cx-5/with-no-key-a-row-belongs-to-its-place` | `seen` |
| never looks at a list again | `cx-5/with-no-key-the-last-place-goes` | `there` `seen` `same` `typed` |
| never looks at a list again | `cx-6/none-left-takes-the-rows` | `there` |
| never looks at a list again | `cx-9/a-row-that-went-hears-no-more` | `there` `calls` `writes` |
| tells no script at assign | `cx-2/assign-reaches-a-script` | `calls` |
| tells no script at assign | `cx-3/three-values-in-one-go` | `calls` |
| tells no script at assign | `cx-3/a-script-is-told-at-once` | `calls` |
| tells no script at assign | `cx-4/a-new-object-with-the-same-members-writes-nothing` | `calls` |
| tells no script at assign | `cx-4/a-condition-that-stays-true-keeps-what-it-holds` | `calls` |
| tells no script at assign | `cx-6/after-a-move-the-new-one-reaches-the-reader` | `calls` |
| tells no script at assign | `cx-6/a-provider-that-comes-after-none-was-left` | `calls` |
| tells no script at assign | `cx-9/a-row-that-went-hears-no-more` | `calls` |
| tells no script at assign | `cx-9/a-condition-that-went-hears-no-more` | `calls` |
| tells no script at assign | `cx-9/a-box-taken-out-hears-no-more` | `calls` |
| tells no script at assign | `cx-9/stop-ends-the-calls-of-that-one-only` | `calls` |
| tells no script at assign | `cx-9/one-that-stops-itself-while-told` | `calls` |
| tells no script at assign | `cx-9/one-that-stops-another-while-told` | `calls` |
| tells no script at assign | `cx-6/a-subscriber-of-one-context-stays-with-it` | `calls` |
| tells no script at assign | `cx-9/a-subscriber-of-one-context-stops` | `calls` |
| tells no script at assign | `cx-6/after-one-was-put-between-it-reaches-the-reader` | `calls` |
| tells no script at assign | `cx-6/after-a-replacement-the-new-one-reaches-the-reader` | `calls` |
| tells no script at assign | `cx-6/after-one-was-taken-away-the-outer-one-reaches-the-reader` | `calls` |
| tells no script at assign | `cx-9/a-subscriber-of-one-context-stops-another-while-told` | `calls` |
| tells no script at set | `cx-2/set-reaches-a-script` | `calls` |
| tells no script at set | `cx-3/a-script-is-told-at-once-of-a-set` | `readings` `calls` |
| tells no script at set | `cx-3/two-sets-in-one-go` | `calls` |
| notices a change inside | `cx-2/a-change-inside-shows-nothing` | `seen` `attributes` `calls` |
| compares a new value with the object it holds | `cx-2/the-next-assignment-shows-what-was-changed-inside` | `seen` `attributes` |
| draws at each assignment | `cx-3/three-values-in-one-go` | `writes` |
| draws at each assignment | `cx-3/two-sets-in-one-go` | `writes` |
| draws the first value of a go only | `cx-3/three-values-in-one-go` | `seen` |
| draws the first value of a go only | `cx-3/two-contexts-in-one-go` | `seen` |
| draws the first value of a go only | `cx-3/two-sets-in-one-go` | `seen` |
| draws at the next frame and not within one wait | `cx-3/three-values-in-one-go` | `seen` `writes` |
| draws at the next frame and not within one wait | `cx-3/two-contexts-in-one-go` | `seen` |
| draws at the next frame and not within one wait | `cx-3/two-sets-in-one-go` | `seen` `writes` |
| tells a script the last value of a go only | `cx-3/three-values-in-one-go` | `calls` |
| tells a script the last value of a go only | `cx-9/one-that-stops-itself-while-told` | `calls` |
| tells a script only after a wait | `cx-3/a-script-is-told-at-once` | `calls` |
| writes every text again | `cx-4/a-new-object-with-the-same-members-writes-nothing` | `writes` |
| writes every text again | `cx-4/only-the-attribute-that-changed-is-written` | `writes` |
| writes every text again | `cx-5/the-same-key-with-a-new-item` | `writes` |
| writes every text again | `cx-4/a-selection-stays` | `selected` |
| writes every attribute again | `cx-4/a-new-object-with-the-same-members-writes-nothing` | `writes` |
| writes every attribute again | `cx-4/only-the-text-that-changed-is-written` | `writes` |
| puts a new text node for the same words | `cx-4/a-new-object-with-the-same-members-writes-nothing` | `writes` `same` |
| puts a new text node for the same words | `cx-4/only-the-attribute-that-changed-is-written` | `writes` |
| puts a new text node for the same words | `cx-5/the-same-key-with-a-new-item` | `writes` |
| puts a new text node for the same words | `cx-4/a-selection-stays` | `selected` |
| makes what a condition holds anew | `cx-4/a-condition-that-stays-true-keeps-what-it-holds` | `same` `focus` `typed` |
| makes what a condition holds anew | `cx-9/a-condition-that-went-hears-no-more` | `writes` |
| draws the whole page anew | `cx-3/three-values-in-one-go` | `writes` |
| draws the whole page anew | `cx-3/two-sets-in-one-go` | `writes` `calls` |
| draws the whole page anew | `cx-4/a-new-object-with-the-same-members-writes-nothing` | `same` `focus` `typed` |
| draws the whole page anew | `cx-4/only-the-text-that-changed-is-written` | `writes` |
| draws the whole page anew | `cx-4/only-the-attribute-that-changed-is-written` | `writes` |
| draws the whole page anew | `cx-4/a-condition-that-stays-true-keeps-what-it-holds` | `same` `focus` `typed` |
| draws the whole page anew | `cx-5/the-same-key-with-a-new-item` | `same` `writes` `focus` `typed` |
| draws the whole page anew | `cx-5/moved-and-new-at-once` | `same` `focus` `typed` |
| draws the whole page anew | `cx-5/a-new-key-is-a-new-row` | `same` |
| draws the whole page anew | `cx-5/an-added-key-adds-a-row` | `same` `typed` |
| draws the whole page anew | `cx-5/a-key-that-is-gone-takes-its-row` | `same` `focus` `typed` |
| draws the whole page anew | `cx-5/with-no-key-a-row-belongs-to-its-place` | `same` `focus` `typed` |
| draws the whole page anew | `cx-5/with-no-key-the-last-place-goes` | `same` `typed` |
| draws the whole page anew | `cx-6/after-a-move-the-new-one-reaches-the-reader` | `calls` |
| draws the whole page anew | `cx-6/a-provider-that-comes-after-none-was-left` | `calls` |
| draws the whole page anew | `cx-9/a-row-that-went-hears-no-more` | `writes` |
| draws the whole page anew | `cx-9/a-condition-that-went-hears-no-more` | `writes` |
| draws the whole page anew | `cx-9/a-box-taken-out-hears-no-more` | `writes` |
| draws the whole page anew | `cx-9/stop-ends-the-calls-of-that-one-only` | `calls` |
| draws the whole page anew | `cx-3/a-script-is-told-at-once-of-a-set` | `calls` |
| draws the whole page anew | `cx-4/a-selection-stays` | `selected` |
| draws the whole page anew | `cx-6/a-subscriber-of-one-context-stays-with-it` | `calls` |
| draws the whole page anew | `cx-5/the-key-is-the-member-that-the-list-names` | `same` `focus` `typed` |
| draws the whole page anew | `cx-6/after-one-was-put-between-it-reaches-the-reader` | `calls` |
| draws the whole page anew | `cx-6/after-a-replacement-the-new-one-reaches-the-reader` | `calls` |
| draws the whole page anew | `cx-6/after-one-was-taken-away-the-outer-one-reaches-the-reader` | `calls` |
| makes every row anew | `cx-5/the-same-key-with-a-new-item` | `same` `writes` `focus` `typed` |
| makes every row anew | `cx-5/moved-and-new-at-once` | `same` `focus` `typed` |
| makes every row anew | `cx-5/a-new-key-is-a-new-row` | `same` |
| makes every row anew | `cx-5/an-added-key-adds-a-row` | `same` `typed` |
| makes every row anew | `cx-5/a-key-that-is-gone-takes-its-row` | `same` `focus` `typed` |
| makes every row anew | `cx-5/with-no-key-a-row-belongs-to-its-place` | `same` `focus` `typed` |
| makes every row anew | `cx-5/with-no-key-the-last-place-goes` | `same` `typed` |
| makes every row anew | `cx-9/a-row-that-went-hears-no-more` | `writes` |
| makes every row anew | `cx-5/the-key-is-the-member-that-the-list-names` | `same` `focus` `typed` |
| keeps rows by place although there is a key | `cx-5/moved-and-new-at-once` | `same` `focus` `typed` |
| keeps rows by place although there is a key | `cx-5/a-new-key-is-a-new-row` | `same` `typed` |
| keeps rows by place although there is a key | `cx-5/a-key-that-is-gone-takes-its-row` | `same` `focus` `typed` |
| keeps rows by place although there is a key | `cx-5/the-key-is-the-member-that-the-list-names` | `same` `focus` `typed` |
| takes a member as a key where none is named | `cx-5/with-no-key-a-row-belongs-to-its-place` | `same` `focus` `typed` |
| takes a member as a key where none is named | `cx-5/with-no-key-the-last-place-goes` | `same` `typed` |
| leaves a changed item of a kept row as it was | `cx-5/the-same-key-with-a-new-item` | `seen` `writes` |
| leaves a changed item of a kept row as it was | `cx-5/moved-and-new-at-once` | `seen` |
| leaves a changed item of a kept row as it was | `cx-5/with-no-key-a-row-belongs-to-its-place` | `seen` |
| leaves a changed item of a kept row as it was | `cx-5/with-no-key-the-last-place-goes` | `seen` |
| leaves kept rows in their old order | `cx-5/moved-and-new-at-once` | `seen` `same` `focus` `typed` |
| leaves kept rows in their old order | `cx-5/the-key-is-the-member-that-the-list-names` | `seen` `same` `focus` `typed` |
| uses a gone row for a new key | `cx-5/a-new-key-is-a-new-row` | `same` `typed` |
| keeps a row whose key is gone | `cx-5/a-new-key-is-a-new-row` | `seen` `same` `typed` |
| keeps a row whose key is gone | `cx-5/a-key-that-is-gone-takes-its-row` | `there` `seen` `same` `typed` |
| keeps a row whose key is gone | `cx-6/none-left-takes-the-rows` | `there` |
| keeps a row whose key is gone | `cx-9/a-row-that-went-hears-no-more` | `there` `calls` `writes` |
| loses the focus when a row moves | `cx-5/moved-and-new-at-once` | `focus` |
| loses the focus when a row moves | `cx-5/a-key-that-is-gone-takes-its-row` | `focus` |
| loses the focus when a row moves | `cx-5/the-key-is-the-member-that-the-list-names` | `focus` |
| loses what was typed when a row moves | `cx-5/moved-and-new-at-once` | `typed` |
| loses what was typed when a row moves | `cx-5/a-key-that-is-gone-takes-its-row` | `typed` |
| loses what was typed when a row moves | `cx-5/the-key-is-the-member-that-the-list-names` | `typed` |
| adds no row after the first drawing | `cx-2/assign-reaches-a-list` | `seen` |
| adds no row after the first drawing | `cx-2/set-reaches-a-list` | `seen` |
| adds no row after the first drawing | `cx-5/a-new-key-is-a-new-row` | `seen` `same` `typed` |
| adds no row after the first drawing | `cx-5/an-added-key-adds-a-row` | `seen` `typed` |
| keeps the provider after a move | `cx-6/moved-under-another-provider` | `seen` `attributes` |
| keeps the provider after a move | `cx-6/after-a-move-the-one-before-reaches-nobody` | `seen` `attributes` `calls` |
| keeps the provider after a move | `cx-6/after-a-move-the-new-one-reaches-the-reader` | `seen` `attributes` `calls` |
| keeps the provider after a move | `cx-6/a-subscriber-of-one-context-stays-with-it` | `calls` |
| leaves a script with the first provider it had | `cx-6/after-a-move-the-one-before-reaches-nobody` | `calls` |
| leaves a script with the first provider it had | `cx-6/after-a-move-the-new-one-reaches-the-reader` | `calls` |
| leaves a script with the first provider it had | `cx-6/after-one-was-put-between-the-outer-one-reaches-nobody` | `calls` |
| leaves a script with the first provider it had | `cx-6/the-replaced-one-reaches-nobody` | `calls` |
| leaves a script with the first provider it had | `cx-6/the-one-taken-away-reaches-nobody` | `calls` |
| leaves a script with the first provider it had | `cx-6/with-none-left-the-old-one-reaches-nobody` | `calls` |
| leaves a script with the first provider it had | `cx-6/a-subscriber-of-one-context-stays-with-it` | `calls` |
| leaves a script with the first provider it had | `cx-6/after-one-was-put-between-it-reaches-the-reader` | `calls` |
| leaves a script with the first provider it had | `cx-6/after-a-replacement-the-new-one-reaches-the-reader` | `calls` |
| leaves a script with the first provider it had | `cx-6/after-one-was-taken-away-the-outer-one-reaches-the-reader` | `calls` |
| leaves a script with the first provider it had | `cx-6/a-provider-that-comes-after-none-was-left` | `calls` |
| does not notice a provider put between | `cx-6/a-provider-put-between` | `seen` |
| does not notice a provider put between | `cx-6/after-one-was-put-between-the-outer-one-reaches-nobody` | `seen` `calls` |
| does not notice a provider put between | `cx-6/after-one-was-put-between-it-reaches-the-reader` | `seen` `calls` |
| does not notice a provider put between | `cx-6/a-provider-that-comes-after-none-was-left` | `readings` `seen` `attributes` `calls` |
| does not notice a replaced provider | `cx-6/a-provider-replaced-on-the-same-box` | `seen` |
| does not notice a replaced provider | `cx-6/the-replaced-one-reaches-nobody` | `seen` `calls` |
| does not notice a replaced provider | `cx-6/after-a-replacement-the-new-one-reaches-the-reader` | `seen` `calls` |
| does not notice a provider taken away | `cx-6/taken-away-with-one-further-out` | `seen` |
| does not notice a provider taken away | `cx-6/the-one-taken-away-reaches-nobody` | `seen` `calls` |
| does not notice a provider taken away | `cx-6/none-left-empties-a-text` | `seen` |
| does not notice a provider taken away | `cx-6/none-left-empties-an-attribute` | `attributes` |
| does not notice a provider taken away | `cx-6/none-left-makes-a-condition-false` | `there` |
| does not notice a provider taken away | `cx-6/none-left-takes-the-rows` | `there` |
| does not notice a provider taken away | `cx-6/with-none-left-the-old-one-reaches-nobody` | `seen` `calls` |
| does not notice a provider taken away | `cx-6/after-one-was-taken-away-the-outer-one-reaches-the-reader` | `seen` `calls` |
| does not notice a provider taken away | `cx-6/a-provider-that-comes-after-none-was-left` | `readings` |
| does not draw when a provider is taken away | `cx-6/taken-away-with-one-further-out` | `seen` |
| does not draw when a provider is taken away | `cx-6/none-left-empties-a-text` | `seen` |
| does not draw when a provider is taken away | `cx-6/none-left-empties-an-attribute` | `attributes` |
| does not draw when a provider is taken away | `cx-6/none-left-makes-a-condition-false` | `there` |
| does not draw when a provider is taken away | `cx-6/none-left-takes-the-rows` | `there` |
| does not draw when a provider is taken away | `cx-6/a-provider-that-comes-after-none-was-left` | `readings` |
| takes back a provider that was taken away when it gets a value | `cx-6/the-one-taken-away-reaches-nobody` | `seen` `calls` |
| takes back a provider that was taken away when it gets a value | `cx-6/with-none-left-the-old-one-reaches-nobody` | `seen` `calls` |
| keeps the last text with none left | `cx-6/none-left-empties-a-text` | `seen` |
| keeps the last text with none left | `cx-6/with-none-left-the-old-one-reaches-nobody` | `seen` |
| keeps the last text with none left | `cx-6/a-provider-that-comes-after-none-was-left` | `readings` |
| keeps the last attribute with none left | `cx-6/none-left-empties-an-attribute` | `attributes` |
| keeps the last attribute with none left | `cx-6/a-provider-that-comes-after-none-was-left` | `readings` |
| keeps what a condition held with none left | `cx-6/none-left-makes-a-condition-false` | `there` |
| keeps the rows with none left | `cx-6/none-left-takes-the-rows` | `there` |
| reads the member value as the whole value | `cx-7/a-member-called-value` | `seen` |
| shows the path for a missing member | `cx-1/a-member-the-near-one-lacks-is-not-taken-from-the-far-one` | `seen` |
| shows the path for a missing member | `cx-7/a-missing-member-shows-nothing` | `seen` `attributes` |
| shows the path for a missing member | `cx-7/a-missing-member-is-told-once` | `seen` |
| shows the path for a missing member | `cx-7/a-missing-deeper-member-is-not-told` | `seen` |
| shows the path for a missing member | `cx-7/a-member-further-down` | `seen` |
| keeps the old words when a member goes | `cx-1/a-member-the-near-one-lacks-is-not-taken-from-the-far-one` | `seen` |
| keeps the old words when a member goes | `cx-7/a-missing-member-shows-nothing` | `seen` `attributes` |
| keeps the old words when a member goes | `cx-7/a-member-further-down` | `seen` |
| tells nothing about a missing member | `cx-7/a-missing-member-is-told-once` | `told` |
| tells about a missing member at each place | `cx-7/a-missing-member-is-told-once` | `told` |
| tells about a missing member at each drawing | `cx-7/a-missing-member-is-told-once` | `told` |
| tells with the data in it | `cx-7/a-missing-member-is-told-once` | `dataTold` |
| tells about a deeper member too | `cx-7/a-member-further-down` | `told` |
| tells about a deeper member too | `cx-7/a-missing-deeper-member-is-not-told` | `told` |
| reads a text as markup | `cx-8/markup-is-text` | `seen` |
| lets any address pass | `cx-8/a-script-address-is-refused` | `attributes` |
| lets any address pass | `cx-8/a-script-address-written-another-way-is-refused` | `attributes` |
| knows a script address only as written in small letters | `cx-8/a-script-address-written-another-way-is-refused` | `attributes` |
| refuses every address | `cx-8/a-script-address-is-refused` | `readings` |
| refuses every address | `cx-8/a-script-address-written-another-way-is-refused` | `readings` |
| refuses every address | `cx-8/a-good-address-passes` | `readings` `attributes` |
| keeps the old address when it refuses one | `cx-8/a-script-address-is-refused` | `attributes` |
| keeps the old address when it refuses one | `cx-8/a-script-address-written-another-way-is-refused` | `attributes` |
| still tells the script of a row that went | `cx-9/a-row-that-went-hears-no-more` | `calls` |
| still tells the script of a condition that went | `cx-9/a-condition-that-went-hears-no-more` | `calls` |
| still tells the script of a box that was taken out | `cx-9/a-box-taken-out-hears-no-more` | `calls` |
| still writes into what left the page | `cx-9/a-row-that-went-hears-no-more` | `writes` |
| still writes into what left the page | `cx-9/a-condition-that-went-hears-no-more` | `writes` |
| still writes into what left the page | `cx-9/a-box-taken-out-hears-no-more` | `writes` |
| does not stop | `cx-9/stop-ends-the-calls-of-that-one-only` | `calls` |
| does not stop | `cx-9/a-subscriber-of-one-context-stops` | `calls` |
| stops every subscriber at one stop | `cx-9/stop-ends-the-calls-of-that-one-only` | `calls` |
| stops every subscriber at one stop | `cx-9/a-subscriber-of-one-context-stops` | `calls` |
| finishes the go for one that stopped itself | `cx-9/one-that-stops-itself-while-told` | `calls` |
| tells one that another has just stopped | `cx-9/one-that-stops-another-while-told` | `calls` |
| tells one that another has just stopped | `cx-9/a-subscriber-of-one-context-stops-another-while-told` | `calls` |
| gives a script the farthest provider | `cx-6/after-one-was-put-between-the-outer-one-reaches-nobody` | `calls` |
| gives a script the farthest provider | `cx-10/a-script-gets-the-nearest` | `asked` |
| gives a script the farthest provider | `cx-6/after-one-was-put-between-it-reaches-the-reader` | `calls` |
| gives a script the farthest provider | `cx-6/after-a-replacement-the-new-one-reaches-the-reader` | `calls` |
| does not leave a shadow root for a script | `cx-10/asked-from-inside-a-closed-shadow-root` | `asked` |
| loads once for each that asks | `cx-10/loaded-once-for-two-that-ask` | `loads` |
| loads once for each that asks | `cx-10/asked-again-once-it-is-loaded` | `loads` |
| gives nothing to a second that asks while it loads | `cx-10/loaded-once-for-two-that-ask` | `asked` |
| gives nothing where nobody has it | `cx-10/nobody-has-it` | `asked` |
| fails without the name | `cx-10/nobody-has-it` | `asked` |
| draws nothing after assign | `cx-8/a-script-address-in-a-row-is-refused` | `readings` |
| draws nothing after assign | `cx-8/a-script-address-with-tab-is-refused` | `readings` |
| draws nothing after assign | `cx-8/a-script-address-with-newline-is-refused` | `readings` |
| draws nothing after assign | `cx-8/a-script-address-with-carriage-return-is-refused` | `readings` |
| draws nothing after assign | `cx-8/a-script-address-with-leading-control-character-is-refused` | `readings` |
| never draws an attribute again | `cx-8/a-script-address-in-a-row-is-refused` | `readings` |
| never draws an attribute again | `cx-8/a-script-address-with-tab-is-refused` | `readings` |
| never draws an attribute again | `cx-8/a-script-address-with-newline-is-refused` | `readings` |
| never draws an attribute again | `cx-8/a-script-address-with-carriage-return-is-refused` | `readings` |
| never draws an attribute again | `cx-8/a-script-address-with-leading-control-character-is-refused` | `readings` |
| never looks at a list again | `cx-8/a-script-address-in-a-row-is-refused` | `readings` |
| leaves a changed item of a kept row as it was | `cx-8/a-script-address-in-a-row-is-refused` | `readings` |
| reads a text as markup | `cx-8/markup-is-text-on-first-drawing` | `seen` |
| lets any address pass | `cx-8/a-script-address-is-refused-on-first-drawing` | `attributes` |
| lets any address pass | `cx-8/a-script-address-in-a-row-is-refused` | `readings` `attributes` |
| lets any address pass | `cx-8/a-script-address-with-tab-is-refused` | `readings` `attributes` |
| lets any address pass | `cx-8/a-script-address-with-newline-is-refused` | `readings` `attributes` |
| lets any address pass | `cx-8/a-script-address-with-carriage-return-is-refused` | `readings` `attributes` |
| lets any address pass | `cx-8/a-script-address-with-leading-control-character-is-refused` | `readings` `attributes` |
| knows a script address only as written in small letters | `cx-8/a-script-address-with-tab-is-refused` | `readings` `attributes` |
| knows a script address only as written in small letters | `cx-8/a-script-address-with-newline-is-refused` | `readings` `attributes` |
| knows a script address only as written in small letters | `cx-8/a-script-address-with-carriage-return-is-refused` | `readings` `attributes` |
| knows a script address only as written in small letters | `cx-8/a-script-address-with-leading-control-character-is-refused` | `readings` `attributes` |
| reads the first text as markup | `cx-8/markup-is-text-on-first-drawing` | `seen` |
| only trims a script address | `cx-8/a-script-address-with-tab-is-refused` | `readings` `attributes` |
| only trims a script address | `cx-8/a-script-address-with-newline-is-refused` | `readings` `attributes` |
| only trims a script address | `cx-8/a-script-address-with-carriage-return-is-refused` | `readings` `attributes` |
| only trims a script address | `cx-8/a-script-address-with-leading-control-character-is-refused` | `readings` `attributes` |
| checks addresses only after the first drawing | `cx-8/a-script-address-is-refused-on-first-drawing` | `attributes` |
| checks addresses only after the first drawing | `cx-8/a-script-address-in-a-row-is-refused` | `readings` |
| checks addresses only after the first drawing | `cx-8/a-script-address-with-tab-is-refused` | `readings` |
| checks addresses only after the first drawing | `cx-8/a-script-address-with-newline-is-refused` | `readings` |
| checks addresses only after the first drawing | `cx-8/a-script-address-with-carriage-return-is-refused` | `readings` |
| checks addresses only after the first drawing | `cx-8/a-script-address-with-leading-control-character-is-refused` | `readings` |
| checks no address in a row | `cx-8/a-script-address-in-a-row-is-refused` | `readings` `attributes` |
| refuses every address | `cx-8/a-script-address-in-a-row-is-refused` | `readings` |
| refuses every address | `cx-8/a-script-address-with-tab-is-refused` | `readings` |
| refuses every address | `cx-8/a-script-address-with-newline-is-refused` | `readings` |
| refuses every address | `cx-8/a-script-address-with-carriage-return-is-refused` | `readings` |
| refuses every address | `cx-8/a-script-address-with-leading-control-character-is-refused` | `readings` |
| keeps the old address when it refuses one | `cx-8/a-script-address-in-a-row-is-refused` | `attributes` |
| keeps the old address when it refuses one | `cx-8/a-script-address-with-tab-is-refused` | `attributes` |
| keeps the old address when it refuses one | `cx-8/a-script-address-with-newline-is-refused` | `attributes` |
| keeps the old address when it refuses one | `cx-8/a-script-address-with-carriage-return-is-refused` | `attributes` |
| keeps the old address when it refuses one | `cx-8/a-script-address-with-leading-control-character-is-refused` | `attributes` |
| draws nothing after assign | `cx-8/markup-stays-text-in-a-keyed-row` | `readings` `seen` |
| draws nothing after assign | `cx-8/markup-stays-text-in-a-positional-row` | `readings` `seen` |
| draws nothing after assign | `cx-8/markup-stays-text-in-a-condition` | `readings` `seen` |
| draws nothing after assign | `cx-8/a-script-address-with-repeated-characters-is-refused` | `readings` |
| draws nothing after assign | `cx-8/a-script-address-in-a-condition-is-refused` | `readings` |
| never draws an attribute again | `cx-8/a-script-address-with-repeated-characters-is-refused` | `readings` |
| never draws an attribute again | `cx-8/a-script-address-in-a-condition-is-refused` | `readings` |
| never looks at a condition again | `cx-8/markup-stays-text-in-a-condition` | `readings` |
| never looks at a condition again | `cx-8/a-script-address-in-a-condition-is-refused` | `readings` |
| never looks at a list again | `cx-8/markup-stays-text-in-a-keyed-row` | `readings` `seen` |
| never looks at a list again | `cx-8/markup-stays-text-in-a-positional-row` | `readings` `seen` |
| never looks at a list again | `cx-8/a-script-address-with-repeated-characters-is-refused` | `readings` |
| never looks at a list again | `cx-5/the-key-is-the-member-that-the-list-names` | `seen` `same` `focus` `typed` |
| leaves a changed item of a kept row as it was | `cx-8/markup-stays-text-in-a-keyed-row` | `readings` |
| leaves a changed item of a kept row as it was | `cx-8/markup-stays-text-in-a-positional-row` | `readings` |
| leaves a changed item of a kept row as it was | `cx-8/a-script-address-with-repeated-characters-is-refused` | `readings` |
| keeps a row whose key is gone | `cx-8/markup-stays-text-in-a-keyed-row` | `readings` |
| adds no row after the first drawing | `cx-8/markup-stays-text-in-a-keyed-row` | `seen` |
| adds no row after the first drawing | `cx-8/markup-stays-text-in-a-positional-row` | `seen` |
| reads a text as markup | `cx-8/markup-stays-text-in-a-keyed-row` | `readings` `seen` |
| reads a text as markup | `cx-8/markup-stays-text-in-a-positional-row` | `readings` `seen` |
| reads a text as markup | `cx-8/markup-stays-text-in-a-condition` | `readings` `seen` |
| reads a text as markup | `cx-8/what-set-gives-is-text-too` | `seen` |
| lets any address pass | `cx-8/a-script-address-with-repeated-characters-is-refused` | `readings` `attributes` |
| lets any address pass | `cx-8/a-script-address-in-a-condition-is-refused` | `readings` `attributes` |
| knows a script address only as written in small letters | `cx-8/a-script-address-with-repeated-characters-is-refused` | `readings` `attributes` |
| knows a script address only as written in small letters | `cx-8/a-script-address-in-a-condition-is-refused` | `readings` `attributes` |
| reads the first text as markup | `cx-8/markup-stays-text-in-a-keyed-row` | `readings` `seen` |
| reads the first text as markup | `cx-8/markup-stays-text-in-a-positional-row` | `readings` `seen` |
| reads the first text as markup | `cx-8/markup-stays-text-in-a-condition` | `readings` `seen` |
| only trims a script address | `cx-8/a-script-address-with-repeated-characters-is-refused` | `readings` `attributes` |
| only trims a script address | `cx-8/a-script-address-in-a-condition-is-refused` | `readings` `attributes` |
| checks addresses only after the first drawing | `cx-8/a-script-address-with-repeated-characters-is-refused` | `readings` |
| checks addresses only after the first drawing | `cx-8/a-script-address-in-a-condition-is-refused` | `readings` `attributes` |
| checks no address in a row | `cx-8/a-script-address-with-repeated-characters-is-refused` | `readings` `attributes` |
| reads the first row text as markup | `cx-8/markup-is-text-on-first-drawing` | `seen` |
| reads the first row text as markup | `cx-8/markup-stays-text-in-a-keyed-row` | `readings` `seen` |
| reads the first row text as markup | `cx-8/markup-stays-text-in-a-positional-row` | `readings` `seen` |
| reads an updated row text as markup | `cx-8/markup-stays-text-in-a-keyed-row` | `readings` |
| reads an updated row text as markup | `cx-8/markup-stays-text-in-a-positional-row` | `readings` |
| reads the first conditional text as markup | `cx-8/markup-stays-text-in-a-condition` | `readings` `seen` |
| reads an updated conditional text as markup | `cx-8/markup-stays-text-in-a-condition` | `readings` |
| removes only the first address control character | `cx-8/a-script-address-with-repeated-characters-is-refused` | `readings` `attributes` |
| removes only the first address control character | `cx-8/a-script-address-in-a-condition-is-refused` | `readings` `attributes` |
| removes only one of each address control character | `cx-8/a-script-address-with-repeated-characters-is-refused` | `readings` `attributes` |
| removes only one of each address control character | `cx-8/a-script-address-in-a-condition-is-refused` | `readings` `attributes` |
| removes only one of each address control character | `cx-8/an-address-with-the-scheme-unlisted-is-refused` | `readings` `attributes` |
| checks no address on first conditional drawing | `cx-8/a-script-address-in-a-condition-is-refused` | `readings` `attributes` |
| checks no address on conditional update | `cx-8/a-script-address-in-a-condition-is-refused` | `readings` |
| refuses every address | `cx-8/a-script-address-with-repeated-characters-is-refused` | `readings` |
| refuses every address | `cx-8/a-script-address-in-a-condition-is-refused` | `readings` |
| keeps the old address when it refuses one | `cx-8/a-script-address-with-repeated-characters-is-refused` | `attributes` |
| keeps the old address when it refuses one | `cx-8/a-script-address-in-a-condition-is-refused` | `readings` |
| draws nothing after assign | `cx-8/a-script-address-with-mixed-control-characters-is-refused` | `readings` |
| draws nothing after assign | `cx-4/a-selection-stays` | `attributes` |
| draws nothing after assign | `cx-5/the-key-is-the-member-that-the-list-names` | `seen` `same` `focus` `typed` |
| draws nothing after assign | `cx-6/after-one-was-put-between-it-reaches-the-reader` | `seen` |
| draws nothing after assign | `cx-6/after-a-replacement-the-new-one-reaches-the-reader` | `seen` |
| draws nothing after assign | `cx-6/after-one-was-taken-away-the-outer-one-reaches-the-reader` | `seen` |
| draws nothing after assign | `cx-7/a-member-further-down` | `readings` `seen` |
| draws nothing after assign | `cx-8/an-address-with-the-scheme-data-is-refused` | `readings` |
| draws nothing after assign | `cx-8/an-address-with-the-scheme-vbscript-is-refused` | `readings` |
| draws nothing after assign | `cx-8/an-address-with-the-scheme-unlisted-is-refused` | `readings` |
| never draws an attribute again | `cx-8/a-script-address-with-mixed-control-characters-is-refused` | `readings` |
| never draws an attribute again | `cx-4/a-selection-stays` | `attributes` |
| never draws an attribute again | `cx-8/an-address-with-the-scheme-data-is-refused` | `readings` |
| never draws an attribute again | `cx-8/an-address-with-the-scheme-vbscript-is-refused` | `readings` |
| never draws an attribute again | `cx-8/an-address-with-the-scheme-unlisted-is-refused` | `readings` |
| never draws an attribute again | `cx-8/what-set-gives-is-text-too` | `attributes` |
| lets any address pass | `cx-8/a-script-address-with-mixed-control-characters-is-refused` | `readings` `attributes` |
| lets any address pass | `cx-8/an-address-with-the-scheme-data-is-refused` | `readings` `attributes` |
| lets any address pass | `cx-8/an-address-with-the-scheme-vbscript-is-refused` | `readings` `attributes` |
| lets any address pass | `cx-8/an-address-with-the-scheme-unlisted-is-refused` | `readings` `attributes` |
| lets any address pass | `cx-8/what-set-gives-is-text-too` | `attributes` |
| knows a script address only as written in small letters | `cx-8/a-script-address-with-mixed-control-characters-is-refused` | `readings` `attributes` |
| knows a script address only as written in small letters | `cx-8/an-address-with-the-scheme-data-is-refused` | `attributes` |
| knows a script address only as written in small letters | `cx-8/an-address-with-the-scheme-vbscript-is-refused` | `attributes` |
| knows a script address only as written in small letters | `cx-8/an-address-with-the-scheme-unlisted-is-refused` | `readings` `attributes` |
| only trims a script address | `cx-8/a-script-address-with-mixed-control-characters-is-refused` | `readings` `attributes` |
| only trims a script address | `cx-8/an-address-with-the-scheme-vbscript-is-refused` | `attributes` |
| only trims a script address | `cx-8/an-address-with-the-scheme-unlisted-is-refused` | `readings` `attributes` |
| checks addresses only after the first drawing | `cx-8/a-script-address-with-mixed-control-characters-is-refused` | `readings` |
| checks addresses only after the first drawing | `cx-8/an-address-with-the-scheme-data-is-refused` | `readings` |
| checks addresses only after the first drawing | `cx-8/an-address-with-the-scheme-vbscript-is-refused` | `readings` |
| checks addresses only after the first drawing | `cx-8/an-address-with-the-scheme-unlisted-is-refused` | `readings` |
| refuses every address | `cx-8/a-script-address-with-mixed-control-characters-is-refused` | `readings` |
| refuses every address | `cx-8/an-address-with-the-scheme-data-is-refused` | `readings` |
| refuses every address | `cx-8/an-address-with-the-scheme-vbscript-is-refused` | `readings` |
| refuses every address | `cx-8/an-address-with-the-scheme-unlisted-is-refused` | `readings` |
| refuses every address | `cx-8/what-set-gives-is-text-too` | `readings` |
| keeps the old address when it refuses one | `cx-8/a-script-address-with-mixed-control-characters-is-refused` | `attributes` |
| keeps the old address when it refuses one | `cx-8/an-address-with-the-scheme-data-is-refused` | `attributes` |
| keeps the old address when it refuses one | `cx-8/an-address-with-the-scheme-vbscript-is-refused` | `attributes` |
| keeps the old address when it refuses one | `cx-8/an-address-with-the-scheme-unlisted-is-refused` | `attributes` |
| keeps the old address when it refuses one | `cx-8/what-set-gives-is-text-too` | `attributes` |
| removes only the first address control character | `cx-8/a-script-address-with-mixed-control-characters-is-refused` | `readings` `attributes` |
| removes only the first address control character | `cx-8/an-address-with-the-scheme-unlisted-is-refused` | `readings` `attributes` |
| tells a script of a set only after a wait | `cx-3/a-script-is-told-at-once-of-a-set` | `readings` `calls` |
| tells a script of a set only after a wait | `cx-3/two-sets-in-one-go` | `calls` |
| tells a subscriber of one context of every context of that name | `cx-6/a-subscriber-of-one-context-stays-with-it` | `calls` |
| ends a subscriber of one context when the page moves | `cx-6/a-subscriber-of-one-context-stays-with-it` | `calls` |
| tells the data in a second message | `cx-7/a-missing-member-is-told-once` | `dataTold` |
| tells the data in a second message | `cx-7/a-missing-deeper-member-is-not-told` | `dataTold` |
| loads again for one that asks later | `cx-10/asked-again-once-it-is-loaded` | `loads` |
| takes the member id as the key whatever the list names | `cx-5/the-key-is-the-member-that-the-list-names` | `same` `focus` `typed` |
| hears nothing from a provider that no text read at first | `cx-4/a-condition-that-stays-true-keeps-what-it-holds` | `calls` |
| hears nothing from a provider that no text read at first | `cx-5/the-same-key-with-a-new-item` | `seen` `writes` |
| hears nothing from a provider that no text read at first | `cx-5/moved-and-new-at-once` | `seen` `same` `focus` `typed` |
| hears nothing from a provider that no text read at first | `cx-5/a-new-key-is-a-new-row` | `seen` `same` `typed` |
| hears nothing from a provider that no text read at first | `cx-5/an-added-key-adds-a-row` | `seen` `typed` |
| hears nothing from a provider that no text read at first | `cx-5/a-key-that-is-gone-takes-its-row` | `there` `seen` `same` `focus` `typed` |
| hears nothing from a provider that no text read at first | `cx-5/the-key-is-the-member-that-the-list-names` | `seen` `same` `focus` `typed` |
| hears nothing from a provider that no text read at first | `cx-5/with-no-key-a-row-belongs-to-its-place` | `seen` |
| hears nothing from a provider that no text read at first | `cx-5/with-no-key-the-last-place-goes` | `there` `seen` `same` `typed` |
| hears nothing from a provider that no text read at first | `cx-6/after-a-move-the-new-one-reaches-the-reader` | `seen` `attributes` `calls` |
| hears nothing from a provider that no text read at first | `cx-6/after-one-was-put-between-it-reaches-the-reader` | `seen` `calls` |
| hears nothing from a provider that no text read at first | `cx-6/after-a-replacement-the-new-one-reaches-the-reader` | `seen` `calls` |
| hears nothing from a provider that no text read at first | `cx-6/after-one-was-taken-away-the-outer-one-reaches-the-reader` | `seen` `calls` |
| hears nothing from a provider that no text read at first | `cx-6/a-subscriber-of-one-context-stays-with-it` | `calls` |
| hears nothing from a provider that no text read at first | `cx-6/a-provider-that-comes-after-none-was-left` | `seen` `attributes` `calls` |
| hears nothing from a provider that no text read at first | `cx-8/markup-stays-text-in-a-keyed-row` | `readings` `seen` |
| hears nothing from a provider that no text read at first | `cx-8/markup-stays-text-in-a-positional-row` | `readings` `seen` |
| hears nothing from a provider that no text read at first | `cx-8/a-script-address-in-a-row-is-refused` | `readings` |
| hears nothing from a provider that no text read at first | `cx-8/a-script-address-is-refused` | `attributes` |
| hears nothing from a provider that no text read at first | `cx-8/a-script-address-written-another-way-is-refused` | `attributes` |
| hears nothing from a provider that no text read at first | `cx-8/a-script-address-with-tab-is-refused` | `readings` |
| hears nothing from a provider that no text read at first | `cx-8/a-script-address-with-newline-is-refused` | `readings` |
| hears nothing from a provider that no text read at first | `cx-8/a-script-address-with-carriage-return-is-refused` | `readings` |
| hears nothing from a provider that no text read at first | `cx-8/a-script-address-with-leading-control-character-is-refused` | `readings` |
| hears nothing from a provider that no text read at first | `cx-8/a-script-address-with-mixed-control-characters-is-refused` | `readings` |
| hears nothing from a provider that no text read at first | `cx-8/a-script-address-with-repeated-characters-is-refused` | `readings` |
| hears nothing from a provider that no text read at first | `cx-8/a-script-address-in-a-condition-is-refused` | `readings` |
| hears nothing from a provider that no text read at first | `cx-8/an-address-with-the-scheme-data-is-refused` | `readings` |
| hears nothing from a provider that no text read at first | `cx-8/an-address-with-the-scheme-vbscript-is-refused` | `readings` |
| hears nothing from a provider that no text read at first | `cx-8/an-address-with-the-scheme-unlisted-is-refused` | `readings` |
| hears nothing from a provider that no text read at first | `cx-8/a-good-address-passes` | `attributes` |
| hears nothing from a provider that no text read at first | `cx-9/a-row-that-went-hears-no-more` | `calls` |
| hears nothing from a provider that no text read at first | `cx-9/a-condition-that-went-hears-no-more` | `calls` |
| reads no member further down | `cx-7/a-member-further-down` | `readings` |
| reads a member further down only once | `cx-7/a-member-further-down` | `readings` |
| lets a data address pass | `cx-8/an-address-with-the-scheme-data-is-refused` | `readings` `attributes` |
| lets a vbscript address pass | `cx-8/an-address-with-the-scheme-vbscript-is-refused` | `readings` `attributes` |
| refuses only the addresses that run a script | `cx-8/an-address-with-the-scheme-unlisted-is-refused` | `readings` `attributes` |
| reads a text from set as markup | `cx-8/what-set-gives-is-text-too` | `seen` |
| checks no address from set | `cx-8/what-set-gives-is-text-too` | `attributes` |
| draws at every set | `cx-3/two-sets-in-one-go` | `writes` |
| forgets a reader that was left with no provider | `cx-6/a-provider-that-comes-after-none-was-left` | `readings` `seen` `attributes` `calls` |
| tells the old value when a member goes | `cx-7/a-member-further-down` | `dataTold` |
| leaves an empty address where it refuses one | `cx-8/a-script-address-is-refused-on-first-drawing` | `attributes` |
| leaves an empty address where it refuses one | `cx-8/a-script-address-in-a-row-is-refused` | `readings` `attributes` |
| leaves an empty address where it refuses one | `cx-8/a-script-address-is-refused` | `attributes` |
| leaves an empty address where it refuses one | `cx-8/a-script-address-written-another-way-is-refused` | `attributes` |
| leaves an empty address where it refuses one | `cx-8/a-script-address-with-tab-is-refused` | `readings` `attributes` |
| leaves an empty address where it refuses one | `cx-8/a-script-address-with-newline-is-refused` | `readings` `attributes` |
| leaves an empty address where it refuses one | `cx-8/a-script-address-with-carriage-return-is-refused` | `readings` `attributes` |
| leaves an empty address where it refuses one | `cx-8/a-script-address-with-leading-control-character-is-refused` | `readings` `attributes` |
| leaves an empty address where it refuses one | `cx-8/a-script-address-with-mixed-control-characters-is-refused` | `readings` `attributes` |
| leaves an empty address where it refuses one | `cx-8/a-script-address-with-repeated-characters-is-refused` | `readings` `attributes` |
| leaves an empty address where it refuses one | `cx-8/a-script-address-in-a-condition-is-refused` | `readings` `attributes` |
| leaves an empty address where it refuses one | `cx-8/an-address-with-the-scheme-data-is-refused` | `readings` `attributes` |
| leaves an empty address where it refuses one | `cx-8/an-address-with-the-scheme-vbscript-is-refused` | `readings` `attributes` |
| leaves an empty address where it refuses one | `cx-8/an-address-with-the-scheme-unlisted-is-refused` | `readings` `attributes` |
| leaves an empty address where it refuses one | `cx-8/what-set-gives-is-text-too` | `attributes` |
| calls the subscribers of one context from a copy of the list | `cx-9/a-subscriber-of-one-context-stops-another-while-told` | `calls` |
| gives a script the first provider it found for a name | `cx-10/two-places-each-get-their-own` | `asked` |
| starts at the box above the reader | `cx-10/two-places-ask-at-once-for-two-that-load` | `asked` `loads` |
| tells with the data in it | `cx-7/a-missing-member-shows-nothing` | `dataTold` |
| tells the data in a second message | `cx-7/a-missing-member-shows-nothing` | `dataTold` |
| tells the old value when a member goes | `cx-7/a-missing-member-shows-nothing` | `dataTold` |
| tells the old value when the first member of a path goes | `cx-7/a-missing-member-shows-nothing` | `dataTold` |
| gives a script the first provider it found for a name | `cx-10/two-places-ask-at-once-for-two-that-load` | `asked` `loads` |
| gives a second that asks the one now loading under that name | `cx-10/two-places-ask-at-once-for-two-that-load` | `asked` `loads` |

## Running them

`__tests__/contexts.vectors.test.ts` runs the cases on a small model and on each faulty sample.

CX-8 observes literal markup on first drawing, on an update to a retained row or condition,
and after removal and recreation. Both keyed and positional rows are covered. Address cases
observe refusal on first drawing and after a good address, including addresses in rows and
conditions. The repeated-character cases combine a leading blank, two internal tabs, two
internal line feeds, two internal carriage returns and mixed case. The faulty samples that remove only one character,
or only one of each kind, also refuse by a list of script schemes: together the two faults cannot
satisfy the cases. A build that allows by a list and removes too little still refuses these
addresses, as it must. A separate mixed-control case uses one of each kind to distinguish those
two faulty samples. Conditional
addresses are also checked after the condition closes and opens again. These are inert data
in the logic model; it does not execute markup or addresses.

## Rules, their cases and what is not graded

| Rule | Cases | Not graded |
|---|---|---|
| CX-1 | `cx-1/the-nearer-of-two` `cx-1/a-provider-on-the-readers-own-box` `cx-1/another-name-does-not-hide` `cx-1/out-of-an-open-shadow-root` `cx-1/out-of-a-closed-shadow-root` `cx-1/a-member-the-near-one-lacks-is-not-taken-from-the-far-one` | |
| CX-2 | `cx-2/assign-reaches-a-text` `cx-2/assign-reaches-an-attribute` `cx-2/assign-reaches-a-condition` `cx-2/assign-reaches-a-list` `cx-2/assign-reaches-a-script` `cx-2/set-reaches-a-text` `cx-2/set-reaches-an-attribute` `cx-2/set-reaches-a-condition` `cx-2/set-reaches-a-list` `cx-2/set-reaches-a-script` `cx-2/a-change-inside-shows-nothing` `cx-2/the-next-assignment-shows-what-was-changed-inside` | |
| CX-3 | `cx-3/three-values-in-one-go` `cx-3/two-contexts-in-one-go` `cx-3/a-script-is-told-at-once` `cx-3/a-script-is-told-at-once-of-a-set` `cx-3/two-sets-in-one-go` | |
| CX-4 | `cx-4/a-new-object-with-the-same-members-writes-nothing` `cx-4/only-the-text-that-changed-is-written` `cx-4/only-the-attribute-that-changed-is-written` `cx-4/a-condition-that-stays-true-keeps-what-it-holds` `cx-4/a-selection-stays` | a part of a text selected, or a selection over several texts |
| CX-5 | `cx-5/the-same-key-with-a-new-item` `cx-5/moved-and-new-at-once` `cx-5/a-new-key-is-a-new-row` `cx-5/an-added-key-adds-a-row` `cx-5/a-key-that-is-gone-takes-its-row` `cx-5/the-key-is-the-member-that-the-list-names` `cx-5/with-no-key-a-row-belongs-to-its-place` `cx-5/with-no-key-the-last-place-goes` | two items with one key: the rules say nothing of it |
| CX-6 | `cx-6/moved-under-another-provider` `cx-6/after-a-move-the-one-before-reaches-nobody` `cx-6/after-a-move-the-new-one-reaches-the-reader` `cx-6/a-provider-put-between` `cx-6/after-one-was-put-between-it-reaches-the-reader` `cx-6/after-one-was-put-between-the-outer-one-reaches-nobody` `cx-6/a-provider-replaced-on-the-same-box` `cx-6/after-a-replacement-the-new-one-reaches-the-reader` `cx-6/the-replaced-one-reaches-nobody` `cx-6/taken-away-with-one-further-out` `cx-6/after-one-was-taken-away-the-outer-one-reaches-the-reader` `cx-6/the-one-taken-away-reaches-nobody` `cx-6/none-left-empties-a-text` `cx-6/none-left-empties-an-attribute` `cx-6/none-left-makes-a-condition-false` `cx-6/none-left-takes-the-rows` `cx-6/with-none-left-the-old-one-reaches-nobody` `cx-6/a-subscriber-of-one-context-stays-with-it` `cx-6/a-provider-that-comes-after-none-was-left` | whether a subscriber of one context is still called once that context is taken away |
| CX-7 | `cx-7/a-member-called-value` `cx-7/a-member-further-down` `cx-7/a-missing-member-shows-nothing` `cx-7/a-missing-member-is-told-once` `cx-7/a-missing-deeper-member-is-not-told` | |
| CX-8 | `cx-8/markup-is-text` `cx-8/markup-is-text-on-first-drawing` `cx-8/markup-stays-text-in-a-keyed-row` `cx-8/markup-stays-text-in-a-positional-row` `cx-8/markup-stays-text-in-a-condition` `cx-8/a-script-address-is-refused-on-first-drawing` `cx-8/a-script-address-in-a-row-is-refused` `cx-8/a-script-address-is-refused` `cx-8/a-script-address-written-another-way-is-refused` `cx-8/a-script-address-with-tab-is-refused` `cx-8/a-script-address-with-newline-is-refused` `cx-8/a-script-address-with-carriage-return-is-refused` `cx-8/a-script-address-with-leading-control-character-is-refused` `cx-8/a-script-address-with-mixed-control-characters-is-refused` `cx-8/a-script-address-with-repeated-characters-is-refused` `cx-8/a-script-address-in-a-condition-is-refused` `cx-8/an-address-with-the-scheme-data-is-refused` `cx-8/an-address-with-the-scheme-vbscript-is-refused` `cx-8/an-address-with-the-scheme-unlisted-is-refused` `cx-8/what-set-gives-is-text-too` `cx-8/a-good-address-passes` | the other address rules, which stand with the addresses |
| CX-9 | `cx-9/a-row-that-went-hears-no-more` `cx-9/a-condition-that-went-hears-no-more` `cx-9/a-box-taken-out-hears-no-more` `cx-9/stop-ends-the-calls-of-that-one-only` `cx-9/a-subscriber-of-one-context-stops` `cx-9/one-that-stops-itself-while-told` `cx-9/one-that-stops-another-while-told` `cx-9/a-subscriber-of-one-context-stops-another-while-told` | |
| CX-10 | `cx-10/a-script-gets-the-nearest` `cx-10/two-places-each-get-their-own` `cx-10/two-places-ask-at-once-for-two-that-load` `cx-10/asked-from-inside-a-closed-shadow-root` `cx-10/loaded-once-for-two-that-ask` `cx-10/asked-again-once-it-is-loaded` `cx-10/nobody-has-it` | |
