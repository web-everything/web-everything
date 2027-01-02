/**
 * Unit tests for crossStrategy — the Axis-2 lowering / lifting compiler (backlog #078).
 *
 * Covers the report §4 correspondence (map⇄for-each, &&/ternary⇄if, named events, interpolation),
 * structural round-trips, and the failing-by-design LOSSY boundary (eager {x} ⇄ reactive {{x}} /
 * bind-text) — pinned so the compiler flags it instead of silently corrupting.
 */
import { describe, it, expect } from 'vitest';
import { transformSync } from 'esbuild';
import ts from 'typescript';
import { lower, lift } from '../../../renderers/jsx/render-strategy/crossStrategy';

/** Throws where the text is no JSX. */
const parseJsx = (jsx: string) => transformSync(`(<>${jsx}</>);`, { loader: 'jsx', format: 'esm' });

const norm = (s: string) => s.replace(/>\s+</g, '><').replace(/\s+/g, ' ').trim();

/**
 * Whether `lift` takes four times as long for four times as much, and not sixteen times. A clock alone would also measure what else
 * the machine does, so the best of up to five tries counts. Under 50 ms nothing is slow: at these
 * lengths a reader that looks at everything again and again takes longer.
 * One step alone can cost more on a slow machine, for example when a longer text no longer fits where the short one did. So a
 * step over the limit counts only when the next one, from this length to four times as much, is over it too. A reader that
 * looks at everything again takes sixteen times as long at both.
 * `now` is the clock, in milliseconds; only the test of this check itself gives another one.
 */
const expectSteady = (
  source: (length: number) => string, length: number, read: (text: string) => unknown = lift, now = () => performance.now(),
) => {
  const time = (text: string) => { const start = now(); read(text); return now() - start; };
  const step = (from: number, tries: number) => {
    const [short, long] = [source(from), source(from * 4)];
    let [least, most] = [Infinity, Infinity];
    for (let round = 0; round < tries && most >= 50 && !(most < 8 * least); round++) {
      least = Math.min(least, time(short));
      most = Math.min(most, time(long));
    }
    return { least, most, over: most >= 50 && !(most < 8 * least) };
  };
  const first = step(length / 4, 5);
  if (!first.over) return;
  const next = step(length, 3);
  const said = [first, next].map(({ least, most }) => `${most} ms, and ${least} ms for a quarter of it`).join('; then ');
  expect(next.over, said).toBe(false);
};

describe('lower — vdom JSX → declarative-static', () => {
  it('lower converts a map inside a converted condition', () => {
    expect(lower('{ok && <ul>{xs.map(x => <li>x</li>)}</ul>}')).toEqual({
      code: '<template is="if" condition="ok"><ul><template is="for-each" items="xs" item="x"><li>x</li></template></ul></template>',
      lossy: false, diagnostics: [],
    });
  });

  it.each([
    ['{ok ? <ul>{xs.map(x => <li>x</li>)}</ul> : null}', '<template is="if" condition="ok"><ul><template is="for-each" items="xs" item="x"><li>x</li></template></ul></template>'],
    ['{xs.map(x => <li>{ok && <b>x</b>}</li>)}', '<template is="for-each" items="xs" item="x"><li><template is="if" condition="ok"><b>x</b></template></li></template>'],
    ['{xs.map(x => <li>{ok ? <b>x</b> : null}</li>)}', '<template is="for-each" items="xs" item="x"><li><template is="if" condition="ok"><b>x</b></template></li></template>'],
    ['{ok && <ul>{xs.map(x => <li>{ready ? <b>{ys.map(y => <i>y</i>)}</b> : null}</li>)}</ul>}', '<template is="if" condition="ok"><ul><template is="for-each" items="xs" item="x"><li><template is="if" condition="ready"><b><template is="for-each" items="ys" item="y"><i>y</i></template></b></template></li></template></ul></template>'],
    ['{ok ? <ul>{xs.map(x => <li>{ready && <b>{ys.map(y => <i>y</i>)}</b>}</li>)}</ul> : null}', '<template is="if" condition="ok"><ul><template is="for-each" items="xs" item="x"><li><template is="if" condition="ready"><b><template is="for-each" items="ys" item="y"><i>y</i></template></b></template></li></template></ul></template>'],
  ])('lower converts mixed nested control flow: %s', (source, code) => {
    expect(lower(source)).toEqual({ code, lossy: false, diagnostics: [] });
  });

  it.each([
    '{f({a && <b/>})}',
    '{f("{a ? <b/> : null}")}',
    '{f(<Suspense>{use(a)}<b/></Suspense>)}',
    '{f({ok && <ul>{xs.map(x => <li>x</li>)}</ul>})}',
    '{ok || ready && <ul>{xs.map(x => <li>x</li>)}</ul>}',
  ])('lower preserves control flow inside JavaScript: %s', (source) => {
    const out = lower(source);
    expect(out.code).toBe(source);
    expect(out.lossy).toBe(true);
    expect(out.diagnostics.length).toBeGreaterThan(0);
  });

  it('lower keeps apparent control flow in an attribute string as literal text', () => {
    const source = '<p title="{ok && <ul>{xs.map(x => <li>x</li>)}</ul>}"/>';
    expect(lower(source)).toEqual({ code: source, lossy: false, diagnostics: [] });
  });

  it('lower converts a keyed dollar alias and interpolation inside a condition', () => {
    const out = lower('{ok && <ul>{xs.map($x => <li key={$x.id}>{$x.name}</li>)}</ul>}');
    expect(out.code).toBe('<template is="if" condition="ok"><ul><template is="for-each" items="xs" item="$x" key="id"><li>{{ $x.name }}</li></template></ul></template>');
    expect(out.diagnostics.map(({ rule }) => rule)).toEqual(['eager-vs-reactive-interpolation']);
  });

  it('lowers .map() to a for-each template, preserving the alias', () => {
    const out = lower(`{users.map(user => <li>{user.name}</li>)}`);
    expect(norm(out.code)).toBe(
      `<template is="for-each" items="users" item="user"><li>{{ user.name }}</li></template>`
    );
  });

  it('lifts a key={alias.k} prop onto the for-each key attribute', () => {
    const out = lower(`{users.map(user => <div key={user.id} class="row">{user.name}</div>)}`);
    expect(norm(out.code)).toBe(
      `<template is="for-each" items="users" item="user" key="id"><div class="row">{{ user.name }}</div></template>`
    );
  });

  it('lowers logical-and into an if template', () => {
    const out = lower(`{loggedIn && <span class="badge">Hi</span>}`);
    expect(norm(out.code)).toBe(
      `<template is="if" condition="loggedIn"><span class="badge">Hi</span></template>`
    );
  });

  it('lowers a ternary-with-null-else into an if template', () => {
    const out = lower(`{ready ? <p>go</p> : null}`);
    expect(norm(out.code)).toBe(`<template is="if" condition="ready"><p>go</p></template>`);
  });

  it('lowers a named event handler to a string behavior', () => {
    const out = lower(`<button onclick={save}>Save</button>`);
    expect(norm(out.code)).toBe(`<button on:click="save($event)">Save</button>`);
    expect(out.lossy).toBe(false);
  });

  it('flags an inline-closure handler as lossy and drops it', () => {
    const out = lower(`<button onclick={() => save()}>Save</button>`);
    expect(out.lossy).toBe(true);
    expect(out.diagnostics[0].rule).toBe('inline-closure-handler');
    expect(norm(out.code)).toBe(`<button>Save</button>`);
  });

  it('marks eager→reactive interpolation as lossy', () => {
    const out = lower(`<span>{count}</span>`);
    expect(norm(out.code)).toBe(`<span>{{ count }}</span>`);
    expect(out.lossy).toBe(true);
    expect(out.diagnostics[0].rule).toBe('eager-vs-reactive-interpolation');
  });
});

describe('lift — declarative-static → vdom JSX', () => {
  it.each(['-1', '-1.5', '-0', '-0.5', '-.5', '-1e-3', '-1E+3', '-0x1f', '-0b10', '-0o7',
    '+1', '+1.5', '+0', '+.5', '+1e-3', '+0x1f', '+0b10', '+0o7', '1', '1.5', '.5', '1e-3'].flatMap((value) => [
    [`<b>{{${value}}}</b>`, `<b>{${value}}</b>`, false],
    [`<template is="if" condition="${value}"><b>x</b></template>`, `{${value} && <b>x</b>}`, false],
    [`<template is="resource" from="${value}" />`, `<Suspense>{use(${value})}</Suspense>`, false],
    [`<b bind-text="${value}"></b>`, `<b>{${value}}</b>`, true],
  ] as const))('lifts direct signed numeric literals in %s', (source, code, bindText) => {
    const out = lift(source);
    expect(out.code).toBe(code);
    expect(out.lossy).toBe(bindText);
    expect(out.diagnostics.map(({ rule }) => rule)).toEqual(bindText ? ['bind-text-collapses-to-eager'] : []);
    expect(() => parseJsx(out.code)).not.toThrow();
  });

  it('leaves a bind-text whose value has a template in its quotes, and says so', () => {
    const source = `<b a<3 bind-text="{x:'<template type='for-each'></template>'}"></b>`;
    const out = lift(source);
    expect(out.code).toBe(source);
    expect(out.diagnostics.map(({ rule }) => rule)).toEqual(['directive-in-code']);
  });

  it('lifts the type= spelling with an "as" alias, the same as the older is= one', () => {
    const out = lift(
      `<template type="for-each" items="@users as user" key="id"><div>{{@user.name}}</div></template>`
    );
    const older = lift(
      `<template is="for-each" items="users" item="user" key="id"><div>{{ user.name }}</div></template>`
    );
    expect(out.code).toBe(older.code);
    expect(out.code).toContain('users.map(user =>');
  });

  it.each(['', ' ', '\t', '\n', '\r\n', '\u2028', '\u00a0'])(
    'lifts alias interpolations with whitespace %j',
    (space) => {
      const out = lift(
        `<template type="for-each" items="@users as user" key="id"><div>{{${space}@user.name${space}}}</div></template>`
      );
      expect(out).toEqual({
        code: `{users.map(user => <div key={user.id}>{user.name}</div>)}`,
        lossy: false,
        diagnostics: [],
      });
    }
  );

  it.each([
    ['type="for-each" items="@users as user"', 'user'],
    ['is="for-each" items="users" item="user"', 'user'],
    ['is="for-each" items="users" item="$user"', '$user'],
    ['is="for-each" items="users" item="$$"', '$$'],
  ])('lifts qualified keys for %s', (attributes, alias) => {
    const out = lift(
      `<template ${attributes} key="@${alias}.id"><div>{{ @${alias}.name }}</div></template>`
    );
    expect(out).toEqual({
      code: `{users.map(${alias} => <div key={${alias}.id}>{${alias}.name}</div>)}`,
      lossy: false,
      diagnostics: [],
    });
  });

  // Expressions, a handler, a condition and a loop of its own: none of it may change in a loop that stays.
  const BODY = '<div on:click="save($event)" bind-text="@a">{{ @$user.name }}<template type="for-each" items="@user.posts as post"><i>{{@post.id}}</i></template>{{ @user.name }}<template is="if" condition="ok"><b>{{x}}</b></template></div>';

  it.each([
    ['type="for-each" items="@users as $user"', '$user'],
    ['type="for-each" items="@users as user.name"', 'user.name'],
    ['type="for-each" items="@users as first-user"', 'first-user'],
    ['type="for-each" items="@users as first user"', 'first user'],
    ['type="for-each" items="@users as class"', 'class'],
    ['type="for-each" items="@users as a>b"', 'a>b'],
    ['type="for-each" items="$users"', '$users'],
    ['type="for-each" items="users posts"', 'users posts'],
    ['type="for-each" items="\u00a0users as u"', '\u00a0users'],
    ['type="for-each" items=""', ''],
    ['type="for-each" items="@users as 1st"', '1st'],
    ['type="for-each" items="@users as café"', 'café'],
    ['type="for-each" items="users posts as user"', 'users posts'],
    ['type="for-each" items="@$users as user"', '@$users'],
    ['type="for-each" items="my-users as u"', 'my-users'],
    ['type="for-each" items="0.rows as u"', '0.rows'],
    ['type="for-each" items="a..b as u"', 'a..b'],
    ['type="for-each" items="café as u"', 'café'],
    ['type="for-each" items="@users as user" key="@$user.id"', '@$user.id'],
    ['type="for-each" items="@users as user" key="id name"', 'id name'],
    ['type="for-each" items="@users as user" key="a..b"', 'a..b'],
    ['is="for-each" items="users" item="u" key="id name"', 'id name'],
    ['is="for-each" items="my-users" item="u"', 'my-users'],
    ['is="for-each" items="users posts" item="u"', 'users posts'],
    ['is="for-each" items="a..b" item="u"', 'a..b'],
    ['is="for-each" items="users" item="first-user"', 'first-user'],
  ])('leaves a loop with %s untouched, and says why', (attributes, wrong) => {
    const open = `<template ${attributes}>`;
    const loop = `${open}${BODY}</template>`;
    const diagnostics = [{ rule: 'loop-not-one-path', message: expect.stringContaining(`"${wrong}"`), fragment: open }];
    expect(lift(loop)).toEqual({ code: loop, lossy: true, diagnostics });
    expect(lift(`<template is="resource" from="r">${loop}</template><p>{{x}}</p>`)).toEqual({
      code: `<Suspense>{use(r)}${loop}</Suspense><p>{x}</p>`, lossy: true, diagnostics,
    });
    expect(lift(`<template type="for-each" items="rows as row"><p>${loop}{{@row.x}}</p></template>`).code)
      .toBe(`{rows.map(row => <p>${loop}{row.x}</p>)}`);
  });

  it('allows the white space of HTML around a path, and a key with a "-"', () => {
    expect(lift('<template type="for-each" items=" @state.my-users\n as\tuser " key=" data-id "><b>x</b></template>')).toEqual({
      code: '{state["my-users"].map(user => <b key={user["data-id"]}>x</b>)}', lossy: false, diagnostics: [],
    });
  });

  it('finds the end of a loop after a self-closing template in it', () => {
    expect(lift('<template type="for-each" items="users as user"><p><template is="resource" from="r" /></p></template><i></i>').code)
      .toBe('{users.map(user => <p><Suspense>{use(r)}</Suspense></p>)}<i></i>');
  });

  it('keeps a loop that stays inside a condition, whether that one lifts or stays', () => {
    const loop = '<template type="for-each" items="a..b as u"><b>{{@u.x}}</b></template>';
    expect(lift(`<template is="if" condition="ok">${loop}</template>`).code).toBe(`{ok && ${loop}}`);
    const outer = `<template is="if" condition="@a..b">${loop}</template>`;
    expect(lift(outer).code).toBe(outer);
  });

  it('puts a fragment around a body that is no element', () => {
    expect(lift('<template is="if" condition="ok"><template type="for-each" items="users as user">{{@user.name}}, </template></template>').code)
      .toBe('{ok && <>{users.map(user => <>{user.name}, </>)}</>}');
  });

  it.each([
    ['key="id" items="users as user" type="for-each"', '</template>'],
    ['type="for-each" key="id" items="users as user"', '</template>'],
    ['class="x" type="for-each" items="users as user"', '</template>'],
    ["type='for-each' items='users as user'", '</template>'],
    ['type=for-each items="users as user"', '</template>'],
    ['type="for-each"', '</template>'],
    ['type="for-each" items="users as user"', ''],
  ])('leaves a loop that it cannot read, %s%s, untouched, and says why', (attributes, end) => {
    const open = `<template ${attributes}>`;
    const loop = `${open}<b on:click="save($event)">{{@user.name}}</b>${end}`;
    const out = lift(`<p>{{x}}</p>${loop}`);
    expect(out.code).toBe(`<p>{x}</p>${loop}`);
    expect(out.diagnostics).toEqual([{ rule: 'loop-not-read', message: expect.any(String), fragment: open }]);
  });

  it('leaves a self-closing loop alone, and only that', () => {
    const out = lift('<template type="for-each" items="users as user" /><p>{{x}}</p>');
    expect(out.code).toBe('<template type="for-each" items="users as user" /><p>{x}</p>');
    expect(out.diagnostics.map(({ rule }) => rule)).toEqual(['loop-not-read']);
  });

  it('takes an element whose name begins with "template" for an element', () => {
    expect(lift('<template type="for-each" items="users as user" key="id"><template-row>{{@user.name}}</template-row></template>')).toEqual({
      code: '{users.map(user => <template-row key={user.id}>{user.name}</template-row>)}', lossy: false, diagnostics: [],
    });
  });

  it('reads no loop in an element whose name begins with "template"', () => {
    expect(lift('<template-row type="for-each">{{x}}</template-row>')).toEqual({
      code: '<template-row type="for-each">{x}</template-row>', lossy: false, diagnostics: [],
    });
  });

  it('puts a loop that stays back letter by letter', () => {
    const loop = "<template type=\"for-each\" items=\"a..b\">$& $1 $$ $`</template>";
    expect(lift(loop).code).toBe(loop);
  });

  it('puts every kept template back letter by letter, whatever stands between them', () => {
    const loops = ['a', 'b', 'c'].map((name) => `<template type="for-each" items="${name}..x as u"><b>${name}1</b></template>`);
    const between = ['', '0', '1', '2', '10', ' 1 ', '1</p><p>2', '\uE000', '\uE0011', '0\uE001', '\uE0021\uE003'];
    const asOne = (body: string) => (body.includes('</p><p>') ? `<>${body}</>` : body);
    for (const first of between) for (const second of between) {
      const page = `<p>${first}${loops[0]}${second}${loops[1]}${first}${loops[2]}${second}</p>`;
      expect(lift(page).code).toBe(page);
      expect(lift(`<template is="if" condition="ok"><p>${first}${loops[0]}${second}${loops[1]}</p></template>`).code)
        .toBe(`{ok && ${asOne(`<p>${first}${loops[0]}${second}${loops[1]}</p>`)}}`);
    }
  });

  // JavaScript itself says which names no row can have. `await` is only kept in a module.
  it.each(('arguments await break case catch class const continue debugger default delete do else enum eval export extends false finally for function if '
    + 'implements import in instanceof interface let new null package private protected public return static super switch this throw true try typeof '
    + 'var void while with yield').split(' '))('gives no row the name %s', (name) => {
    if (name !== 'await') expect(() => new Function(`"use strict"; (${name}) => 0`)).toThrow();
    const loop = `<template type="for-each" items="@users as ${name}"><b></b></template>`;
    const out = lift(loop);
    expect(out.code).toBe(loop);
    expect(out.diagnostics.map(({ rule }) => rule)).toEqual(['loop-not-one-path']);
  });

  it.each(['class', '@class', 'class.rows', 'new', 'default.items'])('leaves default-named loops with reserved-word sources untouched: %s', (source) => {
    for (const loop of [`<template type="for-each" items="${source}"><b>x</b></template>`, `<template is="for-each" items="${source}" item="row"><b>x</b></template>`]) {
      const out = lift(loop);
      expect(out.code).toBe(loop);
      expect(out.diagnostics.map(({ rule }) => rule)).toEqual(['loop-not-one-path']);
    }
  });

  it('reads a word that JavaScript keeps for itself as a value where it is one, and as a later step', () => {
    expect(lift('<template type="for-each" items="this.rows as row"><b>{{@row.class}}</b></template>').code).toBe('{this.rows.map(row => <b>{row.class}</b>)}');
    expect(lift('<b>{{true}} {{null}}</b>').code).toBe('<b>{true} {null}</b>');
    expect(lift('<b>{{class}}</b>')).toMatchObject({ code: '<b>{{class}}</b>', diagnostics: [{ rule: 'no-javascript-name' }] });
  });

  it.each(['@true', '@this.name', '@null', '@arguments', '!@false'])('leaves {{%s}}: a name of the template is no value of JavaScript', (path) => {
    expect(lift(`<b>{{${path}}}</b>`)).toMatchObject({ code: `<b>{{${path}}}</b>`, diagnostics: [{ rule: 'no-javascript-name' }] });
    expect(lift(`<b>{{${path.replace('@', '')}}}</b>`).diagnostics).toEqual([]);
  });

  it('leaves a loop over a list whose name after the @ is a word of JavaScript', () => {
    const loop = '<template type="for-each" items="@this.rows"><b>{{@item.a}}</b></template>';
    expect(lift(loop)).toMatchObject({ code: loop, diagnostics: [{ rule: 'loop-not-one-path' }] });
  });

  it('leaves a loop of the new spelling that names its row as the older one does', () => {
    const loop = '<template type="for-each" items="rows" item="user"><b>{{@item.name}}</b></template>';
    expect(lift(loop)).toMatchObject({ code: loop, diagnostics: [{ rule: 'loop-not-read', message: expect.stringContaining('after "as"') }] });
  });

  it.each([['rows.length-1', 'rows.length - 1'], ['a-b', 'a - b'], ['user.first', 'user.first']])('reads the resource %s back as the same expression', (from, written) => {
    const down = lower(`<Suspense>{use(${from})}<b>x</b></Suspense>`);
    expect(down.code).toBe(`<template is="resource" from="${written}"><b>x</b></template>`);
    expect(lift(down.code)).toMatchObject({ code: `<Suspense>{use(${written})}<b>x</b></Suspense>`, diagnostics: [] });
  });

  it('finds the key of an element whose attributes have spaces around the =', () => {
    const loop = '<template type="for-each" items="rows" key="id"><p title = {x => x > 1} key={other}></p></template>';
    expect(lift(loop)).toMatchObject({ code: loop, diagnostics: [{ rule: 'key-already-there' }] });
  });

  it.each(['import.meta.env.MODE', 'import.meta', 'super.title', 'super.title.length', 'new.target', 'new.target.name'])('lifts %s, which JavaScript reads as one value', (value) => {
    expect(lift(`<b>{{${value}}}</b>`)).toMatchObject({ code: `<b>{${value}}</b>`, diagnostics: [] });
    expect(lift(`<b bind-text="${value}"></b>`).code).toBe(`<b>{${value}}</b>`);
    expect(lift(`<template is="if" condition="!${value}"><b></b></template>`).code).toBe(`{!${value} && <b></b>}`);
    expect(lift(`<template is="for-each" items="${value}" item="row"><b></b></template>`).code).toBe(`{${value}.map(row => <b></b>)}`);
  });

  it.each(['{import.meta.env.DEV && <b>x</b>}', '<p>{import.meta.env.MODE}</p>', '{import.meta.rows.map(row => <b>x</b>)}'])('gives %s back after lower and lift', (jsx) => {
    expect(lift(lower(jsx).code).code).toBe(jsx);
  });

  it.each(['import', 'import.metal', 'import.env.meta', 'new', 'new.targets', 'super', '@import.meta', '@new.target', '@super.title'])('leaves %s, which JavaScript cannot read', (value) => {
    expect(lift(`<b>{{${value}}}</b>`)).toMatchObject({ code: `<b>{{${value}}}</b>`, diagnostics: [{ rule: 'no-javascript-name' }] });
  });

  it.each(['{a:1}.a', '{a:1}', "fmt('}}')", "fmt('{{')", '`${n}-${m}`', "[{a:1}].map(({a}) => a)", ' {a:{b:1}}.a.b '])('lifts a bind-text value with braces as it is: %s', (value) => {
    const { code } = lift(`<b bind-text="${value}"></b>`);
    expect(code).toBe(`<b>{${value.trim()}}</b>`);
    expect(() => parseJsx(code)).not.toThrow();
  });

  it('leaves a loop of the older spelling without a name, and says why', () => {
    const loop = '<template is="for-each" items="users"><b>{{name}}</b></template>';
    const out = lift(loop);
    expect(out.code).toBe(loop);
    expect(out.diagnostics.map(({ rule }) => rule)).toEqual(['loop-without-name']);
  });

  it('leaves a loop whose key has no element to stand on, and says why', () => {
    const loop = '<template type="for-each" items="users as user" key="id"><template is="if" condition="ok"><b>x</b></template></template>';
    const out = lift(loop);
    expect(out.code).toBe(loop);
    expect(out.diagnostics.map(({ rule }) => rule)).toEqual(['key-without-element']);
  });

  it('lifts a loop inside a loop, and what follows it', () => {
    expect(lift('<template type="for-each" items="users as user" key="id"><p><template type="for-each" items="@user.posts as post"><i>{{@post.first-line}} {{@user.name}}</i></template><template is="if" condition="@user.ok"><b>{{@user.name}}</b></template></p></template>')).toEqual({
      code: '{users.map(user => <p key={user.id}>{user.posts.map(post => <i>{post["first-line"]} {user.name}</i>)}{user.ok && <b>{user.name}</b>}</p>)}',
      lossy: false, diagnostics: [],
    });
  });

  it.each(['<p>{{first-name}}</p>', '<p>{{@café}}</p>', '<p>{{@a..b}}</p>', '<p>{{@a | upper}}</p>', '<template is="if" condition="@a..b"><b>{{x}}</b></template>'])(
    'leaves %s, which JavaScript could not read, and says why',
    (source) => {
      const out = lift(source);
      expect(out.code).toBe(source);
      expect(out.diagnostics.map(({ rule }) => rule)).toEqual(['no-javascript-name']);
    }
  );

  it('names the row "item" when the loop gives no name', () => {
    expect(lift('<template type="for-each" items="users" key="id"><b>{{@item.name}}</b></template>').code)
      .toBe('{users.map(item => <b key={item.id}>{item.name}</b>)}');
  });

  it('writes the values of a context without the @, in a loop and outside one', () => {
    expect(lift('<p>{{@state.title}}</p><template type="for-each" items="@state.users as user"><b>{{@state.title}} {{ title }} {{@user.name}}</b></template>').code)
      .toBe('<p>{state.title}</p>{state.users.map(user => <b>{state.title} {title} {user.name}</b>)}');
    expect(lift('<template is="if" condition="! @state.open"><b bind-text="@state.title"></b></template>').code)
      .toBe('{!state.open && <b>{state.title}</b>}');
  });

  it('writes a step that is no JavaScript name in brackets', () => {
    expect(lift('<p>{{user.first-name}} {{@user.tags.0}} {{user.tags.0.id}}</p>').code)
      .toBe('<p>{user["first-name"]} {user.tags["0"]} {user.tags["0"].id}</p>');
  });

  it.each(['<b>{{user.name}} {{@user.name}}</b>', '<b>{{ user }}</b>', '<b bind-text="user.name"></b>', '<b>{{user | upper}}</b>',
    '<b><template type="for-each" items="user.posts as post"><i></i></template></b>', '<b><template is="if" condition="!user.ok"><i></i></template></b>',
    '<b>{{format(user)}}</b>', '<b>{{format(@user.name, user)}}</b>', "<b>{{format('a', user)}}</b>", '<b>{{user(@user.name)}}</b>', '<b on:click="user.remove($event)"></b>',
    '<b><template is="resource" from="user"></template></b>', '<b><template type="for-each" items="user as user"><i></i></template></b>'])(
    'leaves a loop whose name would hide the page value in %s',
    (body) => {
      const loop = `<template type="for-each" items="users as user">${body}</template>`;
      const out = lift(loop);
      expect(out.code).toBe(loop);
      expect(out.diagnostics.map(({ rule }) => rule)).toEqual(['loop-name-hides-page-value']);
    }
  );

  it.each(['10 -item', 'n -item.x', '!item', 'fn(...item)', '[...item]', "'it\\'s' + item", "'\\'' + item + ''", 'fn(user-item)', '!user-item', 'n - item', 'fn(a.b-item)']
    .flatMap((text) => [[text, ''], [text, ' as item'], [text.replaceAll('item', 'row'), ' as row']]))('leaves a loop whose name hides a page value: %s, items="users%s"', (text, as) => {
    for (const body of [`<b>{{${text}}}</b>`, `<b bind-text="${text}"></b>`]) {
      const loop = `<template type="for-each" items="users${as}">${body}</template>`;
      const out = lift(loop);
      expect(out.code).toBe(loop);
      expect(out.diagnostics.map(({ rule }) => rule)).toEqual(['loop-name-hides-page-value']);
    }
  });

  it.each(["`'${item}'`", "'a' + `'${item}'`", "`it's ${item}, isn't it`", "`${`'${item}'`}`", "`${`${'x' + item}`}'`", "`\\`'${item}'`", "`${f('}', item, '`')}`", "`${'`'}'${item}'`", '`${{ a: item }.a}`',
    "/'/.test(item) || /'/.test(n)", "/'/.test(item) || 'x'", "n /* ' */ + item + 'x'"]
    .flatMap((text) => [[text, ''], [text.replaceAll('item', 'row'), ' as row']]))('leaves a loop whose name hides a page value within a literal: %s, items="users%s"', (text, as) => {
    for (const body of [`<b bind-text="${text}"></b>`, `<b>{{${text}}}</b>`, `<b>{{${text.replaceAll("'", '"')}}}</b>`]) {
      const loop = `<template type="for-each" items="users${as}">${body}</template>`;
      const out = lift(loop);
      expect(out.code).toBe(loop);
      expect(out.diagnostics.map(({ rule }) => rule)).toEqual(['loop-name-hides-page-value']);
    }
  });

  it.each([
    `<a title='{{'><template is="if" condition="item"><i>{{x}}</i></template></a>`, `<a title='{{'><template is="resource" from="item"><i>{{x}}</i></template></a>`,
    `<a title='{{'><i on:click="item.go($event)">{{x}}</i></a>`, `<a title='{{' id=''>{{item}}<i title=''></i></a>`, `<a title='{{'>{{x}}</a><b bind-text="item"></b>`,
    ...['from=', 'items=', 'condition='].flatMap((word) => ['bind-text="item"', 'on:click="item.go($event)"'].flatMap((attribute) =>
      [`<p>{{ "Valid ${word}" + d }}</p>`, `<p>{{ 'Valid ${word}"' + d }}</p>`, `<p title='{{ "Valid ${word}" + d }}'></p>`, `<p>Valid ${word}"x</p>`].map((before) => `${before}<b ${attribute}></b>`))),
    `<b bind-text="'a\\\n' + item + 'b'"></b>`, `<b>{{ "a\\\n" + item + "b" }}</b>`, `<b>{{ f({ a: { b: 1 }}) + item }}</b>`, `<b>{{ '}}' + item }}</b>`,
    `<b>{{ '{{' + item + '' }}</b>`, `<b>{{ item + '{{' }}</b>`, `<b>{{ '}}{{' + item + '' }}</b>`, `<b>{{ "}}{{" + item + "" }}</b>`, `<b>{{{ a: item }.a}}</b>`,
  ])('leaves a loop whose name hides a page value beside loose braces: %s', (body) => {
    const loop = `<template type="for-each" items="users">${body}</template>`;
    const out = lift(loop);
    expect(out.code).toBe(loop);
    expect(out.diagnostics.map(({ rule }) => rule)).toEqual(['loop-name-hides-page-value']);
  });

  it('takes the text between two expressions for no expression', () => {
    expect(lift('<template type="for-each" items="users as item"><b>{{x}} item {{f({ a: 1 })}} item</b></template>').code).toContain('users.map(item =>');
    for (const quote of [`'`, '"']) expect(lift(`<template type="for-each" items="users"><b>{{f(${quote}a\\\nitem${quote})}}</b></template>`).code).toContain('users.map(item =>');
  });

  it.each(['{{', '{{ x ', '{{}}', '}}'])('reads many loose braces in steady time: %s', (braces) => {
    expectSteady((length) => `<template type="for-each" items="users"><b>${braces.repeat(length)}</b></template>`, 40_000);
  });

  it('lifts a loop with `${@item.x}` in a value only where it names its row', () => {
    const loop = (as: string) => `<template type="for-each" items="users${as}"><b bind-text="\`\${@item.x}\`"></b></template>`;
    expect(lift(loop(' as item')).code).toContain('users.map(item =>');
    expect(lift(loop(''))).toMatchObject({ code: loop(''), diagnostics: [{ rule: 'loop-name-hides-page-value' }] });
  });

  it.each(["`'${n}'`", "`${`'${n}'`}`", "f('`item`')", "f('item/x')"])('lifts a loop whose literals read no page value of its name: %s', (text) => {
    expect(lift(`<template type="for-each" items="users"><b bind-text="${text}"></b></template>`).code).toContain('users.map(item =>');
  });

  it.each(['user-item', '10-item', '-item', 'a.b-item', 'user.item', 'fn(a.item)', "fn('item')", "'a\\'item'", 'fn(@item.x)', '@item.item', 'fn("item")', 'fn("a\\"item")'])('lifts a loop that reads no page value of its name: %s', (text) => {
    expect(lift(`<template type="for-each" items="users"><b>{{${text}}}</b></template>`).code).toContain('users.map(item =>');
  });

  it('keeps a loop that only reads a page value with a similar name', () => {
    expect(lift('<template type="for-each" items="users"><b><template is="if" condition=" ! a.b-item"><i></i></template></b></template>').code)
      .toBe('{users.map(item => <b>{!a["b-item"] && <i></i>}</b>)}');
    expect(lift('<template type="for-each" items="users as user"><b>{{username}} {{users.length}}</b></template>').code)
      .toContain('users.map(user =>');
  });

  it.each([['{{format(@user.name)}}', '{format(user.name)}'], ['{{format(first.user)}}', '{format(first.user)}'], ["{{format('user')}}", "{format('user')}"],
    ['{{username}}', '{username}'], ['{{user-name}}', undefined]])(
    'takes %s for no page value named user',
    (text, js = text) => {
      const out = lift(`<template type="for-each" items="users as user"><b>${text}</b></template>`);
      expect(out.code).toBe(`{users.map(user => <b>${js}</b>)}`);
      expect(out.diagnostics.map(({ rule }) => rule)).not.toContain('loop-name-hides-page-value');
    }
  );

  it('lifts a loop in a loop that gives its rows the same name', () => {
    expect(lift('<template type="for-each" items="groups"><ul><template type="for-each" items="@item.rows as item"><li>{{@item.name}}</li></template></ul></template>').code)
      .toBe('{groups.map(item => <ul>{item.rows.map(item => <li>{item.name}</li>)}</ul>)}');
  });

  it.each(['use', 'Suspense'].flatMap((alias) => [
    `type="for-each" items="rows as ${alias}"`,
    `is="for-each" items="rows" item="${alias}"`,
  ].flatMap((attributes) => [
    `<template is="resource" from="@${alias}.r"><b></b></template>`,
    `<template is="resource" from="@${alias}.r" />`,
    `<template is="if" condition="ok"><template is="resource" from="@${alias}.r"><b></b></template></template>`,
    '<template type="for-each" items="children as child"><template is="resource" from="@child.r"><b></b></template></template>',
  ].map((body) => [alias, attributes, body]))))('keeps %s available to a resource inside %s: %s', (alias, attributes, body) => {
    const open = `<template ${attributes}>`;
    const source = `${open}<p>${body}</p></template>`;
    expect(lift(source)).toEqual({ code: source, lossy: true, diagnostics: [{
      rule: 'loop-name-hides-page-value', message: expect.stringContaining(`"${alias}"`), fragment: open,
    }] });
  });

  it.each(['use', 'Suspense'])('lifts a row named %s when resource markup is only attribute text', (alias) => {
    const body = `<p title='<template is="resource" from="r" />'>{{@${alias}.name}}</p>`;
    expect(lift(`<template type="for-each" items="rows as ${alias}">${body}</template>`)).toEqual({
      code: `{rows.map(${alias} => ${body.replace(`{{@${alias}.name}}`, `{${alias}.name}`)})}`,
      lossy: false, diagnostics: [],
    });
  });

  it.each(['\uE000', '\uE0000\uE000', '\uE000\uE001', '\uE0000\uE001'])('leaves a character for private use where it stands: %j', (sign) => {
    const loop = '<template type="for-each" items="users.slice(0)"><i></i></template>';
    expect(lift(`<p>${sign}</p>${loop}`).code).toBe(`<p>${sign}</p>${loop}`);
    expect(lift(`<template is="if" condition="ok">${sign}</template>`).code).toBe(`{ok && <>${sign}</>}`);
    expect(lift(`<template is="if" condition="ok">${loop}</template>${sign}`).code).toBe(`{ok && ${loop}}${sign}`);
  });

  it('keeps eleven distinct loops in place with a digit after every loop', () => {
    const source = Array.from({ length: 11 }, (_, index) =>
      `<template type="for-each" items="rows.slice(${index})"><i>{{@item.name}}</i></template>0`
    ).join('');
    const out = lift(source);
    expect(out.code).toBe(source);
    expect(out.lossy).toBe(true);
    expect(out.diagnostics.map(({ rule }) => rule)).toEqual(Array(11).fill('loop-not-one-path'));
  });

  it('counts an empty key as no key', () => {
    expect(lift('<template type="for-each" items="users as user" key=""><b>x</b></template>').code)
      .toBe('{users.map(user => <b>x</b>)}');
  });

  it.each(['profile.id', 'user.profile.id', '@user.profile.id'])(
    'lifts the item-relative key path %s',
    (key) => {
      const out = lift(
        `<template type="for-each" items="@users as user" key="${key}"><div>{{@user.name}}</div></template>`
      );
      expect(out.code).toBe(
        `{users.map(user => <div key={user.profile?.id}>{user.name}</div>)}`
      );
    }
  );

  it('normalizes only the complete loop alias in interpolations', () => {
    const out = lift(
      `<template type="for-each" items="@users as user"><div>{{ @user }} {{@user.name}} {{@username}} {{@user$other}}</div></template>`
    );
    expect(out.code).toBe(
      `{users.map(user => <div>{user} {user.name} {username} {user$other}</div>)}`
    );
  });

  it('uses bracket access for numeric key path steps', () => {
    const out = lift(
      `<template type="for-each" items="@users as user" key="@user.ids.0"><div>{{ @user.name }}</div></template>`
    );
    expect(out.code).toBe(
      `{users.map(user => <div key={user.ids?.["0"]}>{user.name}</div>)}`
    );
  });

  it('lifts a for-each template back to .map()', () => {
    const out = lift(
      `<template is="for-each" items="users" item="user"><li>{{ user.name }}</li></template>`
    );
    // exact compare — norm would collapse the `=> <li>` space
    expect(out.code).toBe(`{users.map(user => <li>{user.name}</li>)}`);
  });

  it('re-attaches the key onto the body root element', () => {
    const out = lift(
      `<template is="for-each" items="users" item="user" key="id"><div class="row">{{ user.name }}</div></template>`
    );
    expect(out.code).toBe(
      `{users.map(user => <div key={user.id} class="row">{user.name}</div>)}`
    );
  });

  it('lifts an if template back to logical-and', () => {
    const out = lift(`<template is="if" condition="loggedIn"><span>Hi</span></template>`);
    expect(norm(out.code)).toBe(`{loggedIn && <span>Hi</span>}`);
  });

  it('lifts a string behavior back to a named handler', () => {
    const out = lift(`<button on:click="save($event)">Save</button>`);
    expect(norm(out.code)).toBe(`<button onclick={save}>Save</button>`);
  });

  it('lifts a resource template to the vdom use()/Suspense form (not lossy upward)', () => {
    const out = lift(`<template is="resource" from="users"><ul data-bind="items"></ul></template>`);
    expect(norm(out.code)).toBe(`<Suspense>{use(users)}<ul data-bind="items"></ul></Suspense>`);
    expect(out.lossy).toBe(false);
  });

  it('lifts a self-closing resource template', () => {
    const out = lift(`<template is="resource" from="count" />`);
    expect(norm(out.code)).toBe(`<Suspense>{use(count)}</Suspense>`);
    expect(out.lossy).toBe(false);
  });
});

describe('lower — resource (suspend-on-read is lossy, #337)', () => {
  it('lowers the vdom use()/Suspense form to a resource template AND flags resource-suspends-on-read', () => {
    const out = lower(`<Suspense>{use(users)}<ul data-bind="items"></ul></Suspense>`);
    expect(norm(out.code)).toBe(
      `<template is="resource" from="users"><ul data-bind="items"></ul></template>`
    );
    expect(out.lossy).toBe(true);
    expect(out.diagnostics[0].rule).toBe('resource-suspends-on-read');
    expect(out.diagnostics[0].fragment).toBe('use(users)');
  });
});

describe('structural round-trips (reversible by construction)', () => {
  const cases = [
    `<template is="for-each" items="users" item="user"><li>{{ user.name }}</li></template>`,
    `<template is="for-each" items="rows" item="row" key="id"><div class="row">{{ row.label }}</div></template>`,
    `<template is="if" condition="open"><p>shown</p></template>`,
    `<button on:click="save($event)">Save</button>`,
  ];
  for (const declarative of cases) {
    it(`lower(lift(x)) === x for ${declarative.slice(0, 40)}…`, () => {
      const round = lower(lift(declarative).code);
      expect(norm(round.code)).toBe(norm(declarative));
    });
  }
});

describe('the lossy boundary — pinned, never silent (report §4)', () => {
  it('eager {x} and reactive {{x}} are not faithfully reversible — and it is FLAGGED', () => {
    // Going vdom → declarative changes evaluation semantics; the compiler must SAY so.
    const lowered = lower(`<span>{count}</span>`);
    expect(lowered.lossy).toBe(true);
    // The text round-trips, but the lossy flag is the contract: callers must verify, not assume.
    const back = lift(lowered.code);
    expect(norm(back.code)).toBe(`<span>{count}</span>`);
  });

  it('bind-text (reactive attr) collapses onto eager {x}; round-trip is broken BY DESIGN', () => {
    const declarative = `<span bind-text="count"></span>`;
    const lifted = lift(declarative);

    // 1. The compiler FLAGS the collapse rather than silently producing wrong output.
    expect(lifted.lossy).toBe(true);
    expect(lifted.diagnostics[0].rule).toBe('bind-text-collapses-to-eager');
    expect(norm(lifted.code)).toBe(`<span>{count}</span>`);

    // 2. Lowering back canonicalises to {{ }} text — NOT the original bind-text attribute.
    const relowered = lower(lifted.code);
    expect(norm(relowered.code)).toBe(`<span>{{ count }}</span>`);
    expect(norm(relowered.code)).not.toBe(norm(declarative)); // round-trip not identity, by design
  });

  it('resource is STRUCTURALLY reversible but suspend-on-read is flagged on the way down (#337)', () => {
    const declarative = `<template is="resource" from="users"><ul data-bind="items"></ul></template>`;
    // lift is clean; lower restores the exact declarative form but MUST flag the lost suspend-on-read.
    const lifted = lift(declarative);
    expect(lifted.lossy).toBe(false);
    const round = lower(lifted.code);
    expect(norm(round.code)).toBe(norm(declarative)); // text identity…
    expect(round.lossy).toBe(true); // …but the suspend-on-read semantics did not survive — flagged.
    expect(round.diagnostics[0].rule).toBe('resource-suspends-on-read');
  });
});

describe('the lifted JSX shows what the templates say', () => {
  type Scope = Record<string, unknown>;
  const row = (id: number, ok: boolean, rows: Scope[] = []): Scope => ({ id, ok, name: `row ${id}`, load: `load ${id}`, rows });
  const page = { ...row(0, true, [row(1, true, [row(11, true, [row(111, true), row(112, false)]), row(12, false, [row(121, true)])]), row(2, false, [row(21, true, [row(211, true)])])]), no: false, two: 2 };

  /** Compiles JSX, runs it with the values of the page, and writes down what it shows. */
  const show = (jsx: string): string => {
    const { code } = transformSync(`return <>${jsx}</>;`, { loader: 'jsx', jsxFactory: 'h', jsxFragment: 'Fragment' });
    const text = (child: unknown): string => (Array.isArray(child) ? child.map(text).join('') : typeof child === 'string' || typeof child === 'number' ? String(child) : '');
    const h = (tag: string, props: Scope | null, ...children: unknown[]) => {
      const { key } = props ?? {};
      return tag ? `<${tag}${key === undefined ? '' : ` ${key}`}>${text(children)}</${tag}>` : text(children);
    };
    const values: Scope = { h, Fragment: '', Suspense: 'wait', use: (value: unknown) => value, both: (a: string, b: string) => `${a}+${b}`, ...page };
    return new Function(...Object.keys(values), code)(...Object.values(values));
  };

  /** A template and what it shows; `at` is how a value of the nearest row is written, or of the page. */
  interface Piece { html: (at: string, depth: number) => string; shows: (scope: Scope, key?: unknown) => string }
  const piece = (html: Piece['html'], shows: Piece['shows']): Piece => ({ html, shows });
  const loop = (body: Piece, key: boolean, older = false): Piece => piece(
    (at, depth) => `<template ${older ? `is="for-each" items="${at}rows" item="r${depth}"` : `type="for-each" items="${at}rows as r${depth}"`}${key ? ' key="id"' : ''}>${body.html(`@r${depth}.`, depth + 1)}</template>`,
    (scope) => (scope.rows as Scope[]).map((item) => body.shows(item, key ? item.id : undefined)).join(''));
  const DIRECTIVES: Record<string, (body: Piece) => Piece> = {
    'loop': (body) => loop(body, false), 'loop in the older spelling': (body) => loop(body, false, true),
    'loop with a key': (body) => loop(body, true), 'loop with a key in the older spelling': (body) => loop(body, true, true),
    'if': (body) => piece((at, depth) => `<template is="if" condition="${at}ok">${body.html(at, depth)}</template>`, (scope) => (scope.ok ? body.shows(scope) : '')),
    'if not': (body) => piece((at, depth) => `<template is="if" condition="!${at}ok">${body.html(at, depth)}</template>`, (scope) => (scope.ok ? '' : body.shows(scope))),
    'resource': (body) => piece((at, depth) => `<template is="resource" from="${at}load">${body.html(at, depth)}</template>`, (scope) => `<wait>${scope.load}${body.shows(scope)}</wait>`),
  };
  const NAME = piece((at) => `{{${at}name}}`, ({ name }) => String(name));
  /** What can stand in a directive; only the first is one element, on which a key can stand. */
  const BODIES: Record<string, (inner: Piece) => Piece> = {
    'in an element': (inner) => piece((at, depth) => `<p>${inner.html(at, depth)}</p>`, (scope, key) => `<p${key === undefined ? '' : ` ${key}`}>${inner.shows(scope)}</p>`),
    'alone': (inner) => inner,
    'before an element': (inner) => piece((at, depth) => `${inner.html(at, depth)}<i></i>`, (scope) => `${inner.shows(scope)}<i></i>`),
    'after an element': (inner) => piece((at, depth) => `<i></i>${inner.html(at, depth)}`, (scope) => `<i></i>${inner.shows(scope)}`),
    'between two like elements': (inner) => piece((at, depth) => `<i></i>${inner.html(at, depth)}<i></i>`, (scope) => `<i></i>${inner.shows(scope)}<i></i>`),
    'after a text': (inner) => piece((at, depth) => `- ${inner.html(at, depth)}`, (scope) => `- ${inner.shows(scope)}`),
  };
  const directives = Object.keys(DIRECTIVES);
  const bodies = Object.keys(BODIES);
  const within = (names: string[], body: string, last: Piece): Piece => names.reduceRight((inner, name) => DIRECTIVES[name](BODIES[body](inner)), last);

  it.each(['use', 'Suspense'].flatMap((alias) => directives.flatMap((outer) => directives.map((inner) => [alias, inner, outer]))))(
    'a row named %s with a %s in a %s preserves resource names', (alias, inner, outer) => {
      const nested = within([outer, inner], 'in an element', NAME);
      const source = nested.html('', 1).replace(/\br\d+\b/g, alias);
      const out = lift(source);
      if (outer.startsWith('loop') && inner === 'resource') {
        expect(out.code).toBe(source);
        expect(out.lossy).toBe(true);
        expect(out.diagnostics.map(({ rule }) => rule)).toEqual(['loop-name-hides-page-value']);
      } else {
        expect(out.lossy, source).toBe(false);
        expect(show(out.code), source).toBe(nested.shows(page));
      }
    }
  );

  it.each(directives.flatMap((outer) => directives.map((inner) => [inner, outer])))('a %s in a %s', (inner, outer) => {
    for (const around of bodies) for (const body of bodies) {
      const nested = DIRECTIVES[outer](BODIES[around](DIRECTIVES[inner](BODIES[body](NAME))));
      const source = nested.html('', 1);
      const { code, lossy, diagnostics } = lift(source);
      // A key needs one element to stand on. Without it the loop stays, and says so.
      const stays = outer.includes('key') && around !== 'in an element' ? 'outer' : inner.includes('key') && body !== 'in an element' ? 'inner' : '';
      if (stays) {
        expect(new Set(diagnostics.map(({ rule }) => rule)), source).toEqual(new Set(['key-without-element']));
        if (stays === 'outer') expect(code).toBe(source);
      } else {
        expect(lossy, source).toBe(false);
        expect(show(code), `${source}\n${code}`).toBe(nested.shows(page));
      }
    }
  });

  it('three directives in each other', () => {
    for (const a of directives) for (const b of directives) for (const c of directives) for (const body of bodies) {
      if (body !== 'in an element' && `${a}${b}${c}`.includes('key')) continue;
      const nested = within([a, b, c], body, NAME);
      expect(show(lift(nested.html('', 1)).code), nested.html('', 1)).toBe(nested.shows(page));
    }
  });

  it('renders every row of a loop whose body is only an if', () => {
    const out = lift('<template type="for-each" items="rows as r"><template is="if" condition="@r.ok"><i>x</i></template></template>');
    expect(out).toEqual({ code: '{rows.map(r => <>{r.ok && <i>x</i>}</>)}', lossy: false, diagnostics: [] });
    expect(show(out.code)).toBe('<i>x</i>');
  });

  it.each([
    ['no || ok', 'x'], ['ok || no', 'x'], ['no || no', ''], ['!no || ok', 'x'], ['!ok || no', ''], ['! ok || ok', 'x'], ['no ? ok : ok', 'x'], ['ok ? no : ok', ''], ['no ?? ok', ''],
    ['(ok || no)', 'x'], ['ok && no', ''], ["both('a', 'b') === 'a+b'", 'x'], ["name === 'a || b'", ''], ['rows?.length > 1', 'x'], ['ok ?.5:0', 'x'], ['two >= 2', 'x'], ["`it's` === ok || name !== `x's`", 'x'], ['[no, ok][1]', 'x'],
  ])('an if whose condition is %s shows "%s"', (condition, shows) => {
    const jsx = lift(`<template is="if" condition="${condition}">x</template>`);
    expect(jsx.lossy).toBe(false);
    expect(show(jsx.code)).toBe(shows);
    expect(lift(lower(jsx.code.replace('<>x</>', '<b>x</b>')).code).code).toBe(jsx.code.replace('<>x</>', '<b>x</b>'));
  });

  it.each(['rows?.length', 'two === 2', 'two !== 1', 'two <= 2', '(ok || no)', 'both(no || ok, 1)', 'rows[no ? 1 : 0].ok', '`a || b`', "name === 'a, b'"])('puts no brackets around the condition %s', (condition) => {
    expect(lift(`<template is="if" condition="${condition}"><b>x</b></template>`).code).toBe(`{${condition} && <b>x</b>}`);
  });

  it.each(['no || ok && <b>x</b>', 'ok || ok && <b>x</b>'])('{%s} comes back as it was', (expression) => {
    expect(lift(lower(`{${expression}}`).code).code).toBe(`{${expression}}`);
    expect(lower(`{${expression}}`).lossy).toBe(true);
  });

  it.each(['@a..b', '@class', '@', '@r | json'])('leaves a resource from "%s", which JavaScript could not read, and says why', (from) => {
    const source = `<template is="resource" from="${from}"><b>{{x}}</b></template>`;
    const out = lift(source);
    expect(out.code).toBe(source);
    expect(out.diagnostics.map(({ rule }) => rule)).toEqual(['no-javascript-name']);
  });

  it('lifts what is in a template that is no directive, and leaves an if without an end', () => {
    expect(lift('<template is="resource" from="load"><template slot="error"><template is="if" condition="ok"><b>x</b></template></template></template>').code)
      .toBe('<Suspense>{use(load)}<template slot="error">{ok && <b>x</b>}</template></Suspense>');
    expect(lift('<template is="if" condition="ok"><p>{{name}}</p><template is="if" condition="no"><b>x</b></template>').code)
      .toBe('<template is="if" condition="ok"><p>{name}</p>{no && <b>x</b>}');
  });

  it.each(['<p>a</p><p>b</p>', '<p>a</p>b', '<p/><i/>', '<p><p></p></p><p></p>', '<br><br>', '<a.b></a.b><a.b></a.b>', '<p title="</p>"></p>x'])('puts %s in a fragment, and a key nowhere', (body) => {
    expect(lift(`<template is="if" condition="ok">${body}</template>`).code).toBe(`{ok && <>${body}</>}`);
    const keyed = `<template type="for-each" items="rows as r" key="id">${body}</template>`;
    expect(lift(keyed)).toMatchObject({ code: keyed, diagnostics: [{ rule: 'key-without-element' }] });
  });

  it.each(['<p><p>a</p></p>', '<p/>', '<br>', '<x-row a="1>2"><b></b></x-row>', '<p title="a/>b">x</p>', '<a.b><a.b/></a.b>', "<p title='</p>'></p>"])('puts no fragment around %s', (body) => {
    expect(lift(`<template is="if" condition="ok">\n  ${body}\n</template>`).code).toBe(`{ok && ${body}}`);
  });

  it.each(['format(\\u0069tem)', 'format(\\u{69}tem)', 'ite\\u006D + 1', "'a' + \\u0069tem", '`${\\u0069tem}`'])('leaves a loop whose body reads a name with a backslash in it: %s', (text) => {
    for (const as of ['', ' as user']) for (const body of [`<b>{{${text}}}</b>`, `<b bind-text="${text}"></b>`, `<b><template is="if" condition="${text}">x</template></b>`]) {
      const loop = `<template type="for-each" items="rows${as}">${body}</template>`;
      const out = lift(loop);
      expect(out.code).toBe(loop);
      expect(out.diagnostics).toEqual([{ rule: 'loop-name-hides-page-value', message: expect.stringContaining('backslash'), fragment: `<template type="for-each" items="rows${as}">` }]);
    }
  });

  it('lifts a loop where only a text in quotes has a backslash', () => {
    expect(lift("<template type=\"for-each\" items=\"rows\"><b>{{format('\\u0069tem')}}</b></template>").code).toBe("{rows.map(item => <b>{format('\\u0069tem')}</b>)}");
  });

  const IN_ATTRIBUTES = ['<template>', '</template>', '<template is="if">'.replaceAll('"', ''), '</p>', '<p>', '<p', 'a > b', "it's"];
  it.each(IN_ATTRIBUTES)('counts %s in an attribute for text', (text) => {
    const body = `<p title="${text}">x</p>`;
    expect(lift(`<template is="if" condition="ok">${body}</template><i></i>`)).toEqual({ code: `{ok && ${body}}<i></i>`, lossy: false, diagnostics: [] });
    expect(lift(`<template is="resource" from="load"><input title="${text}"/>${body}</template>`)).toEqual({ code: `<Suspense>{use(load)}<input title="${text}"/>${body}</Suspense>`, lossy: false, diagnostics: [] });
    expect(lift(`<template type="for-each" items="rows as r" key="id"><p><x-row title="${text}">{{@r.name}}</x-row></p></template>`))
      .toEqual({ code: `{rows.map(r => <p key={r.id}><x-row title="${text}">{r.name}</x-row></p>)}`, lossy: false, diagnostics: [] });
    expect(lift(`<x-row title="${text}"><template is="if" condition="ok">${body}${body}</template></x-row>`).code).toBe(`<x-row title="${text}">{ok && <>${body}${body}</>}</x-row>`);
  });

  it.each(['<p <', 'a <b ', '<p title=', '<3 '])('lifts what comes after a tag that has no end: %s', (before) => {
    expect(lift(`${before}<template is="if" condition="ok"><b>x</b></template>`).code).toBe(`${before}{ok && <b>x</b>}`);
  });

  it('names a loop with a "<" outside of quotes, and leaves it', () => {
    const loop = '<template type="for-each" items=a<b><b>{{@item.x}}</b></template>';
    expect(lift(loop)).toMatchObject({ code: loop, diagnostics: [{ rule: 'loop-not-read' }] });
  });

  it.each(['type="for-each" items="rows"', 'is="if" condition="ok"', 'is="resource" from="load"'])('leaves what is nested too deep, and says so once: %s', (directive) => {
    const nested = (levels: number) => `${`<template ${directive}><p>`.repeat(levels)}x${'</p></template>'.repeat(levels)}`;
    expect(lift(nested(500))).toMatchObject({ lossy: false, code: expect.not.stringContaining('<template') });
    const { code, diagnostics } = lift(nested(5_000));
    expect(code).toContain(`<p>${nested(4_500)}</p>`);
    expect(diagnostics).toEqual([{ rule: 'nested-too-deep', message: expect.stringContaining('500'), fragment: `<template ${directive}>` }]);
  });

  const open = '<template is="if" condition="ok">';
  it.each<[string, (length: number) => string, number]>([
    ['tags without an end', (n) => '<p '.repeat(n), 16_000],
    ['tags without an end in a template', (n) => `${open}${'<p '.repeat(n)}</template>`, 16_000],
    ['templates without an end tag', (n) => open.repeat(n), 16_000],
    ['end tags alone', (n) => '</template>'.repeat(n), 20_000],
    ['templates in a row', (n) => `${open}</template>`.repeat(n), 8_000],
    ['templates in each other', (n) => `${open.repeat(n)}x${'</template>'.repeat(n)}`, 400],
    ['a template with many elements', (n) => `${open}<p>${'<p></p>'.repeat(n)}</p></template>`, 20_000],
    ['comments without an end in attributes', (n) => `${'<b a={/*'.repeat(n)}*/`, 16_000],
    ['escaped quotes after one that never closes', (n) => `<template type="for-each" items="rows as row"><b>{{ "${'\\"'.repeat(n)} }}</b></template>`, 60_000],
    ['a condition with many brackets', (n) => `<template is="if" condition="${'('.repeat(n)}ok${')'.repeat(n)}">x</template>`, 16_000],
  ])('reads %s in steady time', (_name, source, length) => expectSteady(source, length));

  // These readers move a clock of their own, 60 ms for 400 elements, so what else the machine does changes nothing.
  const checked = (power: number) => () => {
    let clock = 0;
    const read = (text: string) => { clock += 60 * ((text.split('<p></p>').length - 1) / 400) ** power; };
    expectSteady((n) => '<p></p>'.repeat(n), 400, read, () => clock);
  };
  it('finds a reader that takes sixteen times as long for four times as much', () => {
    expect(checked(2)).toThrow(/60 ms, and 3\.75 ms for a quarter of it; then 960 ms, and 60 ms for a quarter of it/);
  });
  it('lets a reader pass that takes four times as long for four times as much', () => {
    expect(checked(1)).not.toThrow();
  });
});

describe('round trip: lower, then lift, gives JSX with the same value', () => {
  const data = {
    users: [{ name: 'Ann', tags: ['a', 'b'] }, { name: 'Bo', tags: [] }], n: 3, m: 1, $x: 5, ok: true, no: false,
    label: { 'x-y': 'dash' }, up: (text: string) => text.toUpperCase(),
  };
  const value = (expression: string) => new Function(...Object.keys(data), `return (${expression});`)(...Object.values(data));

  const EXPRESSIONS = [
    'n', '$x', 'users.length', 'users.length-1', 'users.length - 1', 'n-m', 'n-m-1', 'n -m', '-n', 'n+m', 'n*2-1', '(n-1)*2',
    '1', '3.5', '0', '1e3', '1e-3', '1.5E-3', '1e-3-m', 'n-1e-3', '0x1e-3', '0x1F', '1-1', 'users[0].name', 'users[n-2].name', 'users["0"].name', "label['x-y']", "'x-y'", '"n-1"',
    'up(users[0].name)', "up('x-y')", 'n > m', 'n-1 > m', '!ok', '!n-1', '! n-1', 'ok ? n-1 : m', 'n || m', 'Math.max(n-1, m)',
  ];
  it.each(EXPRESSIONS)('{%s} as text', (expression) => {
    const { code } = lift(lower(`<p>{${expression}}</p>`).code);
    const [, back] = /^<p>\{([^{}]*)\}<\/p>$/.exec(code) ?? [code, 'undefined'];
    expect(value(back)).toEqual(value(expression));
    expect(value(back)).toBeDefined();
  });

  const CONDITIONS = ['ok', '!ok', 'no', 'users.length', 'users.length-1', '!users.length-1', 'n-3', 'n - 3', 'n-m > 2', '1', '0', '1e-3', '!1e-3', 'n-1e-3', "up('x-y')", 'users[n-2]', '!no', '-n'];
  it.each(CONDITIONS.flatMap((condition) => [`{${condition} && <b>x</b>}`, `{${condition} ? <b>x</b> : null}`]))('%s', (source) => {
    const { code } = lift(lower(source).code);
    const [, back] = /^\{([\s\S]*) && <b>x<\/b>\}$/.exec(code) ?? [code, 'undefined'];
    const [, condition] = /^\{([\s\S]*?) (?:&&|\?) /.exec(source)!;
    expect(value(back)).toEqual(value(condition));
  });

  it.each(['n--', '--n', 'n--m'])('{%s} stays as it was, with a word on it', (expression) => {
    const source = `<p>{${expression}}</p>`;
    expect(lower(source)).toMatchObject({ code: source, diagnostics: [{ rule: 'no-javascript-name' }] });
  });

  it('a minus in a loop', () => {
    const source = '{users.map(user => <b key={user.name}>{user.tags.length-1}</b>)}';
    expect(lift(lower(source).code).code.replace(/ - /g, '-')).toBe(source);
  });
});

describe('both ways: the same meaning, or as it was with a word on it', () => {
  const page = (inside: string) => `<template is="if" condition="ok">${inside}</template>`;

  it.each(['1e-3', '1_000', '10n'])('%s goes through both ways', (value) => {
    expect(lift(lower(`<p>{${value}}</p>`).code).code).toBe(`<p>{${value}}</p>`);
  });

  it.each(['a--', '--a', '\\u0061', '/x/', 'a ** b'])('lower leaves {%s}, which no template says, as it was', (value) => {
    const out = lower(`<p>{${value}}</p>`);
    expect(out).toMatchObject({ code: `<p>{${value}}</p>`, diagnostics: [{ rule: 'no-javascript-name' }] });
  });

  it('lower leaves a resource whose name it cannot read', () => {
    const source = '<Suspense>{use(\\u0061)}<b/></Suspense>';
    expect(lower(source)).toMatchObject({ code: source, diagnostics: [{ rule: 'no-javascript-name' }] });
  });

  it.each(['resources["user"]', '"user"', '"a" + "b"', String.raw`resources["a\"b"]`, `'a"b'`])(
    '8780-W11: lower refuses a resource attribute containing a double quote: %s', (from) => {
      const out = lower(`<Suspense>{use(${from})}<b/></Suspense>`);
      expect(out.code).toBe(`<Suspense>{{ use(${from}) }}<b/></Suspense>`);
      expect(out.diagnostics.map(({ rule }) => rule)).toContain('resource-attribute-not-read');
      expect(out.diagnostics.map(({ rule }) => rule)).not.toContain('resource-suspends-on-read');
      expect(lift(out.code).code).toBe(`<Suspense>{use(${from})}<b/></Suspense>`);
    }
  );

  it.each([
    '/* {{ value }} */', '/* } {{ value }} */', '/* <b>{{ value }}</b> */',
    '// {{ value }}\n', '// } {{ value }}\r', '// {{ value }}\u2028', '// {{ value }}\u2029',
    '/{{ value }}/.source', '/[}{{ value }}]/.source', String.raw`/\/{{ value }}/.source`,
    String.raw`/<b>{{ value }}<\/b>/.source`, '/[<b>}{{ value }}</b>]/.source',
    '/* before */ /}{{ value }}/.source', '// before\n /}{{ value }}/.source',
    `${' '.repeat(80)}/}{{ value }}/.source`, '{a: /* } {{ value }} */ 1}',
  ])('8780-L23: lift preserves interpolation inside JavaScript comments and regexes: %j', (code) => {
    const source = `<p>{${code}}</p><b>{{ after }}</b>`;
    const out = lift(source);
    expect(out.code).toBe(`<p>{${code}}</p><b>{after}</b>`);
    expect(out.diagnostics).toContainEqual(expect.objectContaining({ rule: 'interpolation-in-code', fragment: '{{ value }}' }));
  });

  it.each(['<p>{/* } {{ value }}', '<p>{// } {{ value }}'])('lift leaves interpolation in an unfinished comment: %s', (source) => {
    expect(lift(source)).toMatchObject({ code: source, diagnostics: [{ rule: 'interpolation-in-code' }] });
  });

  it.each(["resources['user']", "'é'", String.raw`'\u0022'`, "'a' + 'b'"])(
    'lower still converts a resource expression without literal double quotes: %s', (from) => {
      const out = lower(`<Suspense>{use(${from})}<b/></Suspense>`);
      expect(out.code).toBe(`<template is="resource" from="${from}"><b/></template>`);
      expect(out.diagnostics.map(({ rule }) => rule)).toEqual(['resource-suspends-on-read']);
      expect(lift(out.code).code).toBe(`<Suspense>{use(${from})}<b/></Suspense>`);
    }
  );

  it('lift protects repeated unfinished comments in steady time', () => {
    expectSteady((length) => `<p>{${'/* {{ value }} '.repeat(length / 14)}`, 20_000, lift);
  });

  it.each(['x-é', '_x', '$x', 'x-\u{1F600}'])('a template in an attribute of <%s> is text', (name) => {
    const source = `<${name} title='<template is="if" condition="a">x</template>'>y</${name}>`;
    expect(lift(source)).toEqual({ code: source, lossy: false, diagnostics: [] });
  });

  it.each([
    '<b onClick={() => { go(); }}>x</b>', '<b onClick={e => save({id: 1})}>x</b>', '{rows.map((u, i) => <li>{u.n}</li>)}',
    '{rows.map(u => <li>{u.n}</li>).join(\'\')}', '<p>{x => { return x }}</p>', '{x => x ? <p/> : null}', '{a ? <i/> : b ? <p/> : null}',
    '{a && <i/> || <b/>}', '{rows.map((r) => r.ok && <b/>)}',
  ])('lower keeps %s and says so', (source) => {
    const out = lower(source);
    expect(out.code).toBe(source);
    expect(out.lossy).toBe(true);
    parseJsx(out.code);
  });

  it('lower makes no loop of a body that is not one element', () => {
    expect(lower('{rows.map(r => r.name)}').code).toBe('{{ rows.map(r => r.name) }}');
    expect(lower('{a.map(x => x.b.map(y => <i/>))}').code).not.toContain('for-each');
  });

  it.each(['{a.map(x => {b.map(y => <i/>)})}', '{a.map((x) => { x.b.map(y => <i/>) })}'])('lower leaves %s, whose function gives nothing, and says so', (source) => {
    const out = lower(source);
    expect(out.code).toBe(source);
    expect(out.diagnostics.map(({ rule }) => rule)).toContain('callback-without-value');
  });

  it.each([
    '<p>{/{/.test(x)}</p>', '<p>{"{"}</p>',
    '{f({}) && <p/>}', '<p>{{a: 1}.b}</p>', '{xs.map(x => `${x}`)}',
  ])('lower leaves %s as it is, and says so', (source) => {
    const out = lower(source);
    expect(out.code).toBe(source);
    expect(out.lossy).toBe(true);
    expect(out.diagnostics.map(({ rule }) => rule)).toEqual(['braces-not-read']);
  });

  it.each([
    ['{xs.map(x => <p>{/{/.test(x)}</p>)}', '{/{/.test(x)}'], ['<ul>{xs.map(x => <p>{/{/.test(x)}</p>)}</ul>', '{/{/.test(x)}'],
    ['{a && <p>{/{/.test(b)}</p>}', '{/{/.test(b)}'], ['{a ? <p>{/{/.test(b)}</p> : null}', '{/{/.test(b)}'],
    ['<Suspense>{use(r)}<p>{/{/.test(b)}</p></Suspense>', '{/{/.test(b)}'],
  ])('lower says which braces stay in what it converts: %s', (source, stays) => {
    const { code, diagnostics } = lower(source);
    expect(code).toContain(`<p>${stays}</p></template>`);
    expect(diagnostics.filter(({ rule }) => rule === 'braces-not-read').map(({ fragment }) => fragment.startsWith(stays))).toEqual([true]);
  });

  it.each(['<p>{a}</p>', '<p>{{ a }}</p>', '<p>a</p>', '{a && <p>{b}</p>}', '{xs.map(x => a && <li>{x}</li>)}'])('lower says nothing twice, and nothing of what it converts: %s', (source) => {
    expect(lower(source).diagnostics.map(({ rule }) => rule)).not.toContain('braces-not-read');
  });

  it.each(['<p>{"{"}</p>', '{f({}) && <p/>}', '{xs.map(x => <li>{/{/.test(x)}</li>)}', '{xs.map(x => a && <li>{x}</li>)}', '{a && <li>{x}</li>)}', '{a && <p/>.b}'])('lower says it in steady time for many of %s', (piece) => {
    expectSteady((length) => piece.repeat(length / piece.length), 20_000, lower);
  });

  it('lower makes no resource of a <Suspense> in another, whose tags would cross', () => {
    const out = lower('<Suspense>{use(a)}<Suspense>{use(b)}<p/></Suspense></Suspense>');
    expect(out.code).not.toContain('<template');
    expect(out.diagnostics.map(({ rule }) => rule)).toContain('suspense-in-suspense');
  });

  it.each([
    '<Suspense fallback={<i/>}><p/></Suspense>',
    '<Suspense fallback={<i title="< >"/>}><p/></Suspense>',
    '<Suspense fallback={<Suspense><i/></Suspense>}><p/></Suspense>',
    '<Suspense fallback={ready ? <i/> : <b/>}><p/></Suspense>',
    '<Suspense\n fallback={<i/>}\n><p/></Suspense>',
    '<Suspense fallback="< >"><p/></Suspense>',
    '<Suspense fallback="/>"><p/></Suspense>',
    '<Suspense/>',
    '<Suspense fallback={<i/>}/>',
  ])('lower preserves nested Suspense boundaries with attributes: %s', (nested) => {
    const source = `<Suspense>{use(a)}${nested}</Suspense>`;
    const out = lower(source);
    // The ordinary interpolation pass still lowers the read; the element structure must stay intact.
    expect(out.code).toBe(`<Suspense>{{ use(a) }}${nested}</Suspense>`);
    expect(out.diagnostics.map(({ rule }) => rule)).toContain('suspense-in-suspense');
    expect(out.diagnostics.map(({ rule }) => rule)).not.toContain('resource-suspends-on-read');
    expect(() => parseJsx(out.code.replace('{{ use(a) }}', '{use(a)}'))).not.toThrow();
  });

  it.each(['SuspenseList', 'Suspense.Item', 'Suspense-extra'])('lower still converts resources containing %s', (name) => {
    const body = `<${name}><p/></${name}>`;
    const out = lower(`<Suspense>{use(a)}${body}</Suspense>`);
    expect(out.code).toBe(`<template is="resource" from="a">${body}</template>`);
    expect(out.diagnostics.map(({ rule }) => rule)).toEqual(['resource-suspends-on-read']);
  });

  // Each level that is read twice doubles the work, so a few levels are enough to see it.
  it('lower reads nested callbacks that it leaves once at each level', () => {
    const start = performance.now();
    lower(`${'{a.map(x => {'.repeat(22)}x${'})}'.repeat(22)}`);
    expect(performance.now() - start).toBeLessThan(1_000);
  });

  it('lower leaves the braces of a tag as they are', () => {
    const source = '<p {...props} title="{x}">y</p>';
    expect(lower(source).code).toBe(source);
  });

  it.each(['<p>{ok && {{format(@user.name)}}}</p>', '<p>{ok && "{{format(@user.name)}}"}</p>'])('lift leaves %s in braces of JavaScript, with a word on it', (source) => {
    expect(lift(source)).toMatchObject({ code: source, diagnostics: [{ rule: 'interpolation-in-code' }] });
  });

  it.each(["{{ '}}' + item + '{{' }}", "{{ '{{a}}' }}", "{{ a + '}}' }}"])('lift leaves all of %s', (text) => {
    const source = page(`<p>${text} {{b}}</p>`);
    expect(lift(source)).toMatchObject({ code: `{ok && <p>${text} {b}</p>}`, diagnostics: [{ rule: 'interpolation-not-read' }] });
  });

  it.each([
    ['blanks after a brace', (length: number) => `{${' '.repeat(length)}`],
    ['blanks in braces', (length: number) => `<p>{a${' '.repeat(length)}b}</p>`],
    ['blanks in a handler', (length: number) => `<b onClick={${' '.repeat(length)}`],
    ['blanks in a loop', (length: number) => `{a.map(x => ${' '.repeat(length)}`],
    ['blanks in a use', (length: number) => `<Suspense>{use(${' '.repeat(length)}`],
    ['blanks before a key', (length: number) => `{a.map(x => <b${' '.repeat(length)}/>)}`],
    ['nested callbacks', (length: number) => `${'{a.map(x => {'.repeat(length / 16)}x${'})}'.repeat(length / 16)}`],
  ])('lower reads %s in time that grows with the length', (_, source) => {
    expectSteady(source, 2_000, lower);
    lower(source(80_000));
  }, 120_000);
});

describe('sources that were converted wrongly without a word (card 8780)', () => {
  it.each(["'", '"', '`'].flatMap((quote) =>
    ['', '\\', '\\\\', '\\\\\\', `\\${quote}`, '\\n', '\\\n', '\\\r\n', '\\\u2028', '\\\u2029'].map((escape) =>
      `<p>{${quote}${escape}{{x}}${quote}}</p>`)))('8780-L20: a {{ }} inside a string of JavaScript stays, with a word on it: %j', (source) => {
    expect(lift(source)).toMatchObject({ code: source, diagnostics: [{ rule: 'interpolation-in-code' }] });
  });

  it.each([
    ['8780-W1', '{a ? <i/> : b ? <u/> : null}'],
    ['8780-W4', '{(a ? b : c) && <b class={d}>x</b>}'],
    ['8780-W4', '{(a ?? b) && <b class={d}>x</b>}'],
    ['8780-W4', '{a?.b && <b class={d}>x</b>}'],
    ['8780-W4', "{a === '?' && <b class={d}>x</b>}"],
    ['8780-W5', '{/x-?/.test(a) && <p>{b && <b c={d > 1}/>}</p>}'],
    ['8780-W6', '{f({a: 1})}'],
  ])('%s: %s stays as it is, with a word on it', (_, source) => {
    const out = lower(source);
    expect(out.code).toBe(source);
    expect(out.lossy).toBe(true);
  });

  const when = (cond: string, body: string) => `<template is="if" condition="${cond}">${body}</template>`;

  it('8780-W2: a choice ends at its own brace, so the one after it is converted', () => {
    const { code, diagnostics } = lower('{a ? <i/> : <u/>} t {b ? <p/> : null}');
    expect(code).toBe(`{a ? <i/> : <u/>} t ${when('b', '<p/>')}`);
    expect(diagnostics).toMatchObject([{ rule: 'expression-with-markup', fragment: '{a ? <i/> : <u/>}' }]);
  });

  it.each([
    ['{a && <p>{b && <b>x</b>}</p>}', when('a', `<p>${when('b', '<b>x</b>')}</p>`)],
    ['{a && <p>{b && <b>{x}</b>}</p>}', when('a', `<p>${when('b', '<b>{{ x }}</b>')}</p>`)],
  ])('8780-W3: a condition in the element of another is converted too: %s', (source, expected) => {
    const { code } = lower(source);
    expect(code).toBe(expected);
    expect(lift(code).code).toBe(source);
  });

  it('8780-W10: lower reads many conditions without an end in steady time', () => {
    expectSteady((length) => '{a && <b>'.repeat(length / 9), 20_000, lower);
  });

  it.each(['Link', 'Input', 'Meta'])('a component <%s> is no element of HTML that has no end tag', (name) => {
    const element = `<${name}>go</${name}>`;
    expect(lower(`{items.map(i => ${element})}`)).toMatchObject({ code: `<template is="for-each" items="items" item="i">${element}</template>`, diagnostics: [] });
    expect(lower(`{ok && ${element}}`)).toMatchObject({ code: when('ok', element), diagnostics: [] });
  });

  it.each(['INPUT', 'LINK', 'input'])('<%s> is the element of HTML without an end tag, so one with an end tag stays, with a word on it', (name) => {
    for (const source of [`{xs.map(x => <${name} key={x.id}>go</${name}>)}`, `{ok && <${name}>go</${name}>}`]) {
      const { code, lossy } = lower(source);
      expect(code).toBe(source);
      expect(lossy).toBe(true);
    }
  });

  it('an element of HTML without an end tag is still one element', () => {
    expect(lower('{ok && <br>}').code).toBe(when('ok', '<br>'));
  });

  it.each([
    ['{a && <i/>}{b && <b>x</b>}', when('a', '<i/>') + when('b', '<b>x</b>')],
    ['{a ? <i/> : null}{b ? <b>x</b> : null}', when('a', '<i/>') + when('b', '<b>x</b>')],
    ['{a && <i/>}<u>{b && <b>x</b>}</u>', `${when('a', '<i/>')}<u>${when('b', '<b>x</b>')}</u>`],
  ])('a condition ends at its own brace: %s', (source, expected) => {
    expect(lower(source)).toMatchObject({ code: expected, diagnostics: [] });
  });

  it.each(["{a && <b>{'</b>'}</b>}", "{a ? <b>{'</b>'}</b> : null}", "{a && <b>{/* </b> */ c}</b>}"])('an end tag in JavaScript ends no condition: %s', (source) => {
    const { code, lossy } = lower(source);
    expect(code).toBe(source);
    expect(lossy).toBe(true);
  });

  it.each(['icon={<b key={$x.id}/>}', 'title="a key={$x.id}"', "title='a key={$x.id}'", 'title={" key={$x.id}"}'])('only a key of the element itself is the key of a loop, not the one in %s', (attribute) => {
    const source = `{xs.map($x => <li ${attribute}/>)}`;
    const { code } = lower(source);
    expect(code).toBe(`<template is="for-each" items="xs" item="$x"><li ${attribute}/></template>`);
    expect(lift(code).code).toBe(source);
    const keyed = lower(`{xs.map($x => <li ${attribute} key={$x.id}/>)}`).code;
    expect(keyed).toBe(`<template is="for-each" items="xs" item="$x" key="id"><li ${attribute}/></template>`);
  });

  it('a key after a spread stays on the element, with a word on it; one before it does not', () => {
    const after = '{xs.map(x => <li {...props} key={x.id}/>)}';
    const out = lower(after);
    expect(out).toMatchObject({ lossy: true, diagnostics: [{ rule: 'key-after-spread', fragment: 'key={x.id}' }] });
    expect(lift(out.code).code).toBe(after);
    const before = '{xs.map(x => <li key={x.id} {...props}/>)}';
    expect(lower(before)).toMatchObject({ code: '<template is="for-each" items="xs" item="x" key="id"><li {...props}/></template>', diagnostics: [] });
    expect(lift(lower(before).code).code).toBe(before);
  });

  it('lower reads many loops in braces that stay in steady time', () => {
    expectSteady((length) => `{f(<div>${'{a.map(x => <b>'.repeat(length / 20)}${'</b>)}'.repeat(length / 20)}</div>)}`, 20_000, lower);
  });

  it('an end tag of <Suspense> in an attribute ends no resource', () => {
    const source = '<Suspense>{use(a)}<b title="</Suspense>"/></Suspense>';
    const { code } = lower(source);
    expect(code).toBe('<template is="resource" from="a"><b title="</Suspense>"/></template>');
    expect(lift(code).code).toBe(source);
  });

  it('with an end tag of <Suspense> in JavaScript there is no resource, with a word on it', () => {
    const out = lower("<Suspense>{use(a)}<b>{'</Suspense>'}</b></Suspense>");
    expect(out.code).not.toContain('<template');
    expect(out.diagnostics.map(({ rule }) => rule)).toContain('suspense-not-read');
  });

  it.each(['\n', '\r\n'])('a string that a backslash takes to the next line (%j) is one string', (end) => {
    for (const quote of ["'", '"']) {
      const source = `<p>{${quote}a\\${end}xx } {{x}}${quote}}</p>`;
      expect(lift(source)).toMatchObject({ code: source, lossy: true, diagnostics: [{ rule: 'interpolation-in-code' }] });
    }
  });

  it.each(['<p title=" onClick={go}"/>', "<p title=' onClick={go}'/>", '<p title={" onClick={go}"}/>'])('a text that looks like a handler is none: %s', (source) => {
    expect(lower(source)).toMatchObject({ code: source, diagnostics: [] });
  });

  it('a handler in a string of JavaScript stays', () => {
    const source = "<p>{'<b onClick={go}>x</b>'}</p>";
    expect(lower(source)).toMatchObject({ code: source, lossy: true });
  });

  it('a handler of an element in the braces of an attribute stays, with a word on it', () => {
    const source = '<p icon={<b onClick={go}/>} onClick={go}/>';
    expect(lower(source)).toMatchObject({
      code: '<p icon={<b onClick={go}/>} on:click="go($event)"/>', diagnostics: [{ rule: 'inline-closure-handler', fragment: 'onClick={' }],
    });
  });

  it('8780-W6: an object in the braces of an attribute stays as it is', () => {
    const source = '<p style={ok ? {a: 1} : null}>x</p>';
    expect(lower(source).code).toBe(source);
  });

  it('8780-W8: a loop ends at its own bracket, not at the first `)}` in its body', () => {
    const source = '{xs.map(x => <li>{f(x)}</li>)}';
    const { code } = lower(source);
    expect(code).toBe('<template is="for-each" items="xs" item="x"><li>{{ f(x) }}</li></template>');
    expect(lift(code).code).toBe(source);
  });

  const loop = (body: string) => `<template is="for-each" items="users" item="user">${body}</template>`;

  it.each([
    ["<li>don't</li>", "<li>don't</li>"],
    ["<li>it's {user.name}</li>", "<li>it's {{ user.name }}</li>"],
    ['<li>a " b</li>', '<li>a " b</li>'],
    ['<li>a ` b</li>', '<li>a ` b</li>'],
    ['<li>a // b</li>', '<li>a // b</li>'],
    ['<li>a /* b</li>', '<li>a /* b</li>'],
    ["<li><>don't</></li>", "<li><>don't</></li>"],
    ["<li><br/>don't</li>", "<li><br/>don't</li>"],
    ["<li tip={<b>don't</b>}>y</li>", "<li tip={<b>don't</b>}>y</li>"],
    // `lowerInterpolation` reads no braces in braces, so this one stays, with a word on it.
    [`<li title="a'b">{f('}')}</li>`, `<li title="a'b">{f('}')}</li>`],
  ])('a quote or a slash in the text of an element is a letter, also in a loop: %s', (body, lowered) => {
    expect(lower(`{users.map(user => ${body})}`).code).toBe(loop(lowered));
  });

  it.each(["<li>{f(/'/)}</li>", `<li>"{f(/'/)}"</li>`, '<li>`{f(/["`]/)}`</li>'])('a quote in a regular expression in braces begins no string: %s', (body) => {
    expect(lower(`{users.map(user => ${body})}`).code.startsWith('<template is="for-each"')).toBe(true);
  });

  it("a loop in a loop keeps an apostrophe in the inner text", () => {
    const { code } = lower("{users.map(user => <ul>{user.pets.map(pet => <li>{pet.name}'s</li>)}</ul>)}");
    expect(code).toBe(loop(`<ul><template is="for-each" items="user.pets" item="pet"><li>{{ pet.name }}'s</li></template></ul>`));
  });

  it("an apostrophe in the text of a condition's element converts", () => {
    expect(lower("{a ? <li title={<b>don't</b>}>y</li> : null}").code).toBe(`<template is="if" condition="a"><li title={<b>don't</b>}>y</li></template>`);
  });

  const deep = (levels: number) => `${'{xs.map(x => <p>'.repeat(levels)}y${'</p>)}'.repeat(levels)}`;

  it('preserves the reported 52,801-character nested map input with a nesting diagnostic', () => {
    const source = '{xs.map(x => <p>'.repeat(2400) + 'x' + '</p>)}'.repeat(2400);
    expect(source).toHaveLength(52_801);
    expect(lower(source)).toEqual({
      code: source,
      lossy: true,
      diagnostics: [{
        rule: 'nested-too-deep',
        message: expect.stringContaining('100'),
        fragment: source.slice(0, 80),
      }],
    });
  });

  it('converts 100 loops in one another', () => {
    const { code, diagnostics } = lower(deep(100));
    expect(code.match(/<template is="for-each"/g)).toHaveLength(100);
    expect(diagnostics).toEqual([]);
  });

  it.each([101, 2400])('leaves the source with %i loops in one another, with a word on it', (levels) => {
    const source = `<b onClick={go}>z</b>${deep(levels)}`;
    expect(lower(source)).toMatchObject({ code: source, lossy: true, diagnostics: [{ rule: 'nested-too-deep' }] });
  });

  const conditions = (levels: number) => `${'{a && <p>'.repeat(levels)}x${'</p>}'.repeat(levels)}`;
  const choices = (levels: number) => `${'{a ? <p>'.repeat(levels)}x${'</p> : null}'.repeat(levels)}`;

  it('converts 100 conditions in one another', () => {
    const { code, diagnostics } = lower(conditions(100));
    expect(code.match(/<template is="if"/g)).toHaveLength(100);
    expect(diagnostics).toEqual([]);
  });

  it.each([101, 3_000])('leaves the source with %i conditions in one another, with a word on it', (levels) => {
    for (const source of [conditions(levels), choices(levels)]) {
      expect(lower(source)).toEqual({ code: source, lossy: true, diagnostics: [{ rule: 'nested-too-deep', message: expect.stringContaining('100'), fragment: source.slice(0, 80) }] });
    }
  });

  it.each([1, 99, 102, 150, 1_000])('says that a handler in %i attributes in one another stays', (levels) => {
    const source = `${'<p a={'.repeat(levels)}<b onClick={go}/>${'}/>'.repeat(levels)}`;
    const { code, diagnostics } = lower(source);
    expect(code).toBe(source);
    expect(diagnostics).toMatchObject([{ rule: levels < 100 ? 'inline-closure-handler' : 'nested-too-deep', fragment: 'onClick={' }]);
  });

  it('reads elements nested in attributes without running out of stack', () => {
    expect(() => lower(`{xs.map(x => ${'<p a={'.repeat(20_000)}`)).not.toThrow();
  });
});

describe('a value is read as JavaScript reads it', () => {
  const stays = (source: string, rules: string[]) => {
    const out = lift(source);
    expect(out.code).toBe(source);
    expect(out.diagnostics.map(({ rule }) => rule)).toEqual(rules);
  };

  it.each(['-.5e-3', 'n-.5e-3', '-1.5e-3-n', 'n - .5E+3', '1_000', '-1_000', 'n-1_000', '10n', '0xffn', '1_0.0_1e1_0', '5.', '.5'])('{%s} comes back with the same value after lower and lift', (text) => {
    const { code } = lift(lower(`<b>{${text}}</b>`).code);
    const back = /^<b>\{([^{}]*)\}<\/b>$/.exec(code)![1];
    const value = (js: string) => new Function('n', `return (${js});`)(js.includes('0xffn') ? 1n : 3);
    expect(value(back)).toBe(value(text));
  });

  it.each(['1st.name', '-1st', '-1-2', '-010', '010', '08', '00', '1__0', '1_', '0_1', '1.n', '0x', '1e', '1e-', '-', '--1', '+-', '0b12', '1.5n', '-1n.x-'])('leaves {{%s}}, which is no number and no path', (text) => {
    stays(`<b>{{${text}}}</b>`, ['no-javascript-name']);
    stays(`<b bind-text="${text}"></b>`, ['no-javascript-name']);
    stays(`<template is="if" condition="${text}"><b>x</b></template>`, ['no-javascript-name']);
    stays(`<template is="resource" from="${text}"><b>x</b></template>`, ['no-javascript-name']);
  });

  it.each(['a b', 'name | upper', 'a & b', 'a = 1', 'a += 1', 'a++', ' n-- ', ' --n ', 'a--b','a ** b', 'a ?? b || c', 'a, b', 'f(', "it's", '`${a`', "'\\x1'", 'x => { y }', '({a, a}) => a', 'a /* b */', 'a // b', '/a/.test(b)', 'class', 'new a', 'a?.', 'f`x`', '@a | b', 'f(@a..b)', 'f(@class)', 'f(@1st)', '@a.b-c + @d', '@rows.length-1 > 0', '@r.two-(1)', 'xs.map(x => @x.y)', 'xs.map(({x}) => ys.map(y => @x))', '10.a', '3in b', '...a', ''])(
    'leaves {{%s}}, which it does not read, and says why', (text) => stays(`<b>{{${text}}}</b>`, ['no-javascript-name']));

  it.each([['format(@user.name)', 'format(user.name)'], ['@a.b + @d', 'a.b + d'], ['typeof@a', 'typeof a'], ['a in@b', 'a in b'], ['void@a.b', 'void a.b'], ['xs.map(x => @a.x + x)', 'xs.map(x => a.x + x)'], ['f(xs.map(x => x), @x)', 'f(xs.map(x => x), x)'], ['@a.b-c', 'a["b-c"]'], ['`${@item.x}`', '`${item.x}`'], ['xs.map((x, {y}) => x + y)', undefined], ['new Date(@at).getTime()', 'new Date(at).getTime()'],
    ['a?.[0]?.(b)', undefined], ['typeof a === "b"', undefined], ['[...a, 1]', undefined], ['café + 1', undefined], ['import.meta.env ?? a', undefined], ["'a | b'", undefined]])('lifts {{%s}}', (text, js = text) => {
    expect(lift(`<b>{{ ${text} }}</b>`)).toEqual({ code: `<b>{${js}}</b>`, lossy: false, diagnostics: [] });
  });

  it('leaves brackets in a hundred others, without a fall', () => {
    expect(lift(`<b>{{${'('.repeat(99)}a${')'.repeat(99)}}}</b>`).lossy).toBe(false);
    stays(`<b>{{${'('.repeat(50_000)}a${')'.repeat(50_000)}}}</b>`, ['no-javascript-name']);
  });

  it('puts brackets around a condition with a "||" after a text with a quote in it', () => {
    expect(lift(`<template is="if" condition="a === '\\'' || b"><b>x</b></template>`).code).toBe(`{(a === '\\'' || b) && <b>x</b>}`);
    expect(lift(`<template is="if" condition="(a || b) && c"><b>x</b></template>`).code).toBe('{(a || b) && c && <b>x</b>}');
  });

  it('lowers a number with a sign as it is, and puts spaces around a minus between two values', () => {
    expect(lower('<b>{-.5e-3}</b>').code).toBe('<b>{{ -.5e-3 }}</b>');
    expect(lower('<b>{n-.5e-3}</b>').code).toBe('<b>{{ n - .5e-3 }}</b>');
  });

  it('lowers a choice between two values as a value', () => {
    expect(lower('<p>{ok ? name : null}</p>').code).toBe('<p>{{ ok ? name : null }}</p>');
  });

  it.each(['{/x/.test(a) && <b class={c}>y</b>}', '{a | b && <b class={c}>y</b>}', '{a ** b ? <b class={c}>y</b> : null}', '{a || b && <b class={c}>y</b>}'])('leaves %s, whose condition it does not read, and says so', (source) => {
    expect(lower(source)).toMatchObject({ code: source, lossy: true, diagnostics: [{ rule: 'expression-with-markup', fragment: source }] });
  });

  it('speaks of an element only where there is one', () => {
    expect(lower('<p style={ok ? {a: 1} : null}>x</p>').diagnostics.map(({ rule }) => rule)).not.toContain('expression-with-markup');
  });

  it('lowers no condition that an attribute could not hold', () => {
    const out = lower('{a === "x" && <b>y</b>}');
    expect(out).toMatchObject({ code: '{a === "x" && <b>y</b>}', diagnostics: [{ rule: 'expression-with-markup' }] });
  });
});

describe('a tag is read as a whole', () => {
  const NAMES = ['p', 'x-row', 'svg:path', 'menu.item', 'menu.sub.item', 'xlink:x-row', 'h1', 'Row'];
  it.each(NAMES)('a key stands after the whole name of <%s>', (name) => {
    for (const [body, lifted] of [[`<${name}>x</${name}>`, `<${name} key={item.id}>x</${name}>`], [`<${name}/>`, `<${name} key={item.id}/>`], [`<${name}\n  title="a>b"/>`, `<${name} key={item.id}\n  title="a>b"/>`]]) {
      const out = lift(`<template type="for-each" items="rows" key="id">${body}</template>`);
      expect(out).toEqual({ code: `{rows.map(item => ${lifted})}`, lossy: false, diagnostics: [] });
      expect(() => parseJsx(out.code)).not.toThrow();
    }
  });

  it.each(NAMES)('a bind-text on <%s>', (name) => {
    expect(lift(`<${name} bind-text="a"></${name}>`).code).toBe(`<${name}>{a}</${name}>`);
  });

  it.each(['key="a"', 'key={a}', 'title="x" key'])('leaves a loop with a key whose element has one: %s', (attribute) => {
    const loop = `<template type="for-each" items="rows" key="id"><p ${attribute}>x</p></template>`;
    expect(lift(loop)).toMatchObject({ code: loop, diagnostics: [{ rule: 'key-already-there' }] });
    expect(lift(loop.replace(' key="id"', '')).lossy).toBe(false);
  });

  it.each([['item', 'item.icon'], ['Row', 'Row'], ['Row', 'Row.Cell']])('leaves a loop whose row "%s" would hide what <%s> stands for', (alias, name) => {
    const loop = `<template type="for-each" items="rows as ${alias}"><p><${name}/></p></template>`;
    expect(lift(loop)).toMatchObject({ code: loop, diagnostics: [{ rule: 'loop-name-hides-page-value' }] });
    expect(lift(loop.replace(`as ${alias}`, 'as other')).lossy).toBe(false);
    expect(lift('<template type="for-each" items="rows as path"><svg:path/></template>').lossy).toBe(false);
  });

  it.each(['data-n={1 < 2}', 'data-n={two > 1}', 'onClick={() => two < 3}', 'title={`<template>`}', "title={'}'}", 'style={{ a: { b: 1 } }}', "title={f({ a: '{' })}", "title={'\\'}'}", "title='<template>'"])('steps over %s', (attribute) => {
    for (const written of [`${attribute} title="<template>"`, `title="</template>" ${attribute}`, `title="</p>" ${attribute}`]) {
      const body = `<p ${written}>x</p>`;
      expect(lift(`<template is="if" condition="ok">${body}</template>{{a}}`)).toEqual({ code: `{ok && ${body}}{a}`, lossy: false, diagnostics: [] });
      expect(lift(`<template type="for-each" items="rows" key="id">${body}</template>`).code).toBe(`{rows.map(item => <p key={item.id} ${written}>x</p>)}`);
    }
  });

  // A name with "$" can't stand here: a loop written `type` refuses such a row.
  it.each(['_Row', '_row'])('leaves a loop with a key whose row "%s" would hide the component of that name', (alias) => {
    const loop = `<template type="for-each" items="rows as ${alias}" key="id"><${alias}/></template>`;
    expect(lift(loop)).toMatchObject({ code: loop, diagnostics: [{ rule: 'loop-name-hides-page-value' }] });
    expect(lift(loop.replace(`as ${alias}`, 'as other')).lossy).toBe(false);
  });

  it.each(['x-\u{1F600}', 'x:y:z'])('writes no key on <%s>, which is no tag that JSX takes', (name) => {
    const loop = `<template type="for-each" items="rows" key="id"><${name}/></template>`;
    expect(lift(loop)).toMatchObject({ code: loop, diagnostics: [{ rule: 'key-without-element' }] });
  });

  it.each([`on:click='item.go($event)'`,'on:click=item.go($event)', 'on:click = "item.go($event)"', `bind-text='item'`, 'bind-text=item', 'bind-text = "item"', 'bind-text="item"'])('sees that a row would hide the page value in %s', (attribute) => {
    const loop = `<template type="for-each" items="rows"><b ${attribute}></b></template>`;
    expect(lift(loop)).toMatchObject({ code: loop, diagnostics: [{ rule: 'loop-name-hides-page-value' }] });
    expect(lift(loop.replace('"rows"', '"rows as row"')).code).toContain('rows.map(row =>');
  });

  it.each([['/["]/', 'x'], ["/[']/", 'x'], ['<i>5" x</i>', 'x'], ["/* don't */ 1", 'x']])('converts what comes after a lone quote in the braces %s', (value) => {
    const page = (condition: string, handler: string, text: string) => `<p a={${value}}>x</p>${condition}<b ${handler}>${text}</b>`;
    expect(lift(page('<template is="if" condition="ok"><b>x</b></template>', 'on:click="f($event)"', '{{q}}'))).toEqual({
      code: page('{ok && <b>x</b>}', 'onclick={f}', '{q}'), lossy: false, diagnostics: [],
    });
  });

  it.each([['<i>don\'t</i>', '<i>can\'t</i>'], ["/* don't */ 1", "/'/"], ['/["]/', '<i>5" x</i>']])('says so when a lone quote in {%s} pairs with one in {%s}', (first, second) => {
    for (const between of ['{{q}}', '<b bind-text="q"></b>', '<b on:click="f($event)"></b>', '<template is="if" condition="ok"><b>x</b></template>']) {
      const source = `<p a={${first}}>${between}</p>\n<p a={${second}}>x</p>`;
      const out = lift(source);
      if (out.code === source) expect(out.diagnostics.map(({ rule }) => rule)).toEqual(['directive-in-braces']);
      else expect(out.code).not.toContain(between);
    }
  });

  it('says so when a lone quote pairs with one before a "}" in a text, and what follows ends up in quotes of the tag', () => {
    const source = `<p a={/'/}>x</p><p a={'}'}>{{q}}</p><p a={/'/}>x</p>`;
    const out = lift(source);
    expect(out.code).toBe(source);
    expect(out.diagnostics.map(({ rule }) => rule)).toEqual(['directive-in-braces']);
  });

  it.each([
    "<p a={/'/}>{{q}}<b a={'}'}>x</b></p><p a={/'/}>x</p>", '<p a={/["]/}>{{q}} x<i a={/["]/}/></p>',
    "<p a={/'/}><b bind-text=\"q\"/><i a={/'/}/></p>", "<p a={/'/}><b on:click=\"f($event)\"/><i a={/'/}/></p>",
  ])('says so when quotes pair and no end tag stands between them: %s', (source) => {
    const out = lift(source);
    expect(out.code).toBe(source);
    expect(out.diagnostics.map(({ rule }) => rule)).toEqual(['directive-in-braces']);
  });

  it.each(['<p a={() => <i style={{ b: 1 }}/>}>x</p>', '<p a={() => <i c={() => 1} style={{ b: 1 }}/>}>x</p>', '<p a={x > 1} style={{ b: 1 }}>x</p>', '<p style = {{ b: 1 }}>x</p>', '<p c={d} style= {{ b: 1 }}/>', '<p a={() => <i/>}>x</p>'])('says nothing of plain JSX in the braces of an attribute: %s', (source) => {
    expect(lift(source)).toEqual({ code: source, lossy: false, diagnostics: [] });
  });

  it.each(["<p a={/'/}>x={{q}}<i a={/'/}/></p>", "<p a={/'/}>x => y={{q}}<i a={/'/}/></p>", "<p a={/'/}><b c={() => 1}/>x={{q}}<i a={/'/}/></p>", '<p a={/["]/}>x={{q}}</p><i a={/["]/}/>', "<p a={/'/}>x ={{q}}<i a={/'/}/></p>"])('says so when "={{" stands in a text between two quotes: %s', (source) => {
    const out = lift(source);
    expect(out).toMatchObject({ code: source, lossy: true });
    expect(out.diagnostics.map(({ rule }) => rule)).toEqual(['directive-in-braces']);
  });

  it.each(['', ' = '])('says so when braces end up in a tag beside its values, after "%s"', (sign) => {
    const source = `<p a={/["]/}><i a={"}"}/><i c="d"/>5"${sign}{{q}}don't</p><p a={/'/}/>`;
    const out = lift(source);
    expect(out).toMatchObject({ code: source, lossy: true });
    expect(out.diagnostics.at(-1)).toMatchObject({ rule: 'directive-in-braces', fragment: '{{q}}' });
  });

  it.each([
    'onClick={() => item.save()}', 'title={item.name}', 'title={ item }', '{...item}', 'title={a[item]}', "title={'item'}", 'title={\\u0069tem.name}', 'a="b" title={`${item.name}`}', 'title={x} data-n={item}', '{ ...item }', '{... item}', '{ ...item.a }', '{ ...f(a = item) }', 'title = {item}', 'title={x.item}', 'item={x}', 'title="{item}"', 'class="item" title={x}', 'title="@item" data-a={x}', 'title="item" style={{ a: 1 }}',
  ])('leaves a loop without a name whose body has "item" in the braces %s', (attribute) => {
    for (const body of [`<button ${attribute}/>`, `<p>{{@item.name}}<b ${attribute}>x</b></p>`, `<template is="if" condition="ok"><b ${attribute}>x</b></template>`]) {
      const loop = (as: string) => `<template type="for-each" items="users${as}">${body}</template>`;
      const out = lift(loop(''));
      expect(out).toMatchObject({ code: loop(''), lossy: true });
      expect(out.diagnostics).toEqual([{ rule: 'loop-name-hides-page-value', message: expect.stringContaining('"item"'), fragment: '<template type="for-each" items="users">' }]);
      for (const name of ['item', 'user']) expect(lift(loop(` as ${name}`)).code).toContain(`users.map(${name} =>`);
    }
  });

  it.each(['{item.name}', '{ok ? <b/> : item.name}', '{f(<b/>, item)}', '{...ok ? <b/> : item}', '{x} item', '<i a={{ b: item }}/>',
      `{'<a href="' + item.url + '">x</a>'}`, `{'<a href="' + item.url + '"/>'}`, '{`<a href="${item.url}">x</a>`}', "{`<a href='${item.url}'>x</a>`}", `{"<a href='" + item.url + "'>x</a>"}`, `{html('<a href="' + item.url + '">')}`,
      '{`<a class="b" href="${f(item)}">x</a>`}', '{/* <a b=" */ item /* "> */}', '{i<item && j>2}', '{i<item && <b/>}', '{i<item.size && j>2}', '{"{{" + item + "}}"}', '{f("{{", item, "}}")}', '{f("a", item)}', '{y ? "a" : item}',
      `<b dangerouslySetInnerHTML={{ __html: '<a href="' + item.url + '">x</a>' }}/>`, '<b { ...f(a="x", item) }/>', '<b {/* a="b" */ ...item}/>', '{(() => { return item })()}',
      "{{ok: {a: 'Yes'}, no: {a: 'No'}}[item.kind].a}", '{{ok: {a: 1}}[item.kind].a}', '{{ok: {}}[item.kind]}', '{{a: {b: 1}}.a.b ? <b/> : item.name}', "{{a: '}}', b: item}.b}", '{{a: {b: 1}} + item}', '{{ ...{ a: item } }.a}', '{{a: 1, b: {c: item}}.b.c}', '{{ [item.kind]: { a: 1 } }.x.a}',
      '{x} <menu.item/>',])('leaves a loop without a name whose body has "item" in the text %s', (text) => {
    const loop = `<template type="for-each" items="users"><p>${text}</p></template>`;
    expect(lift(loop)).toMatchObject({ code: loop, lossy: true, diagnostics: [{ rule: 'loop-name-hides-page-value' }] });
  });

  it.each(['<b { ...item }/>', '<p>{ok ? <b/> : item.name}</p>'])('leaves a loop without a name in another loop beside %s', (body) => {
    const inner = `<template type="for-each" items="@v.rows">${body}</template>`;
    for (const [open, close] of [['', ''], ['<template is="if" condition="ok">', '</template>']]) {
      const out = lift(`<template type="for-each" items="rows as v">${open}${inner}${close}</template>`);
      expect(out.code).toContain(inner);
      expect(out.diagnostics).toMatchObject([{ rule: 'loop-name-hides-page-value' }]);
      const outer = `<template type="for-each" items="rows">${open}${inner.replace('@v.rows', '@item.rows as v')}${close}</template>`;
      expect(lift(outer)).toMatchObject({ code: outer, diagnostics: [{ rule: 'loop-name-hides-page-value' }] });
    }
  });

  it('converts a loop without a name whose body says "item" and has no single brace', () => {
    expect(lift('<template type="for-each" items="users"><menu.item class="item">each item {{@item.name}}, {{f({ a: 1 })}}</menu.item></template>')).toEqual({ code: '{users.map(item => <menu.item class="item">each item {item.name}, {f({ a: 1 })}</menu.item>)}', lossy: false, diagnostics: [] });
  });

  const EDGES: [string, string][] = [
    ['<b>x</b> ', '<b>x</b> '], [' <b>x</b>', ' <b>x</b>'], ['{{@row.name}}, ', '{row.name}, '], [' {{@row.name}}', ' {row.name}'], ['x\t', 'x\t'], [' ', ' '], ['<b>x</b>\u00a0', '<b>x</b>\u00a0'],
    ['\n <b>x</b> ', '\n <b>x</b> '], ['\n\u00a0<b>x</b>\n', '\n\u00a0<b>x</b>\n'], [' <template is="if" condition="ok"><b>x</b></template>', ' {ok && <b>x</b>}'],
  ];
  it.each(EDGES)('keeps the space at the edge of a body: %j', (body, lifted) => {
    for (const [open, code] of [
      ['is="if" condition="ok"', `{ok && <>${lifted}</>}`],
      ['type="for-each" items="rows as row"', `{rows.map(row => <>${lifted}</>)}`],
      ['is="for-each" items="rows" item="row"', `{rows.map(row => <>${lifted}</>)}`],
    ]) expect(lift(`<p><template ${open}>${body}</template></p>`)).toEqual({ code: `<p>${code}</p>`, lossy: false, diagnostics: [] });
  });

  it.each([...EDGES.map(([body]) => body.replace('@row.', '@item.')), '{/* a */} ', ' {a}', '<br> ', 'a < b '])('leaves a loop without a name whose body has a space at its edge: %j', (body) => {
    for (const key of ['', ' key="id"']) {
      const loop = `<template type="for-each" items="rows"${key}>${body}</template>`;
      const diagnostics = [{ rule: 'loop-loses-space', fragment: `<template type="for-each" items="rows"${key}>` }];
      expect(lift(`<p>${loop}</p>`)).toMatchObject({ code: `<p>${loop}</p>`, lossy: true, diagnostics });
      expect(lift(`<template is="if" condition="ok">${loop}</template>`)).toMatchObject({ code: `{ok && ${loop}}`, diagnostics });
      expect(lift(`<template type="for-each" items="lists as list"><p>${loop}</p></template>`)).toMatchObject({ code: `{lists.map(list => <p>${loop}</p>)}`, diagnostics });
    }
  });

  it.each([
    ['of 1,160 signs', `/${'ab'.repeat(578)}}/`], ['with 1,000 parts and a set', `/${'a'.repeat(1000)}[}/]/`], ['with a set of 1,000 signs', `/[${'a'.repeat(1000)}/}]/`],
    ['with a set after an escaped one', '/\\[}[/}]/'], ['with an escaped slash', '/\\/}/'],
  ])('reads a pattern %s to its end', (_, pattern) => {
    for (const directive of ['is="if" condition="ready"', 'type="for-each" items="rows"', 'type="for-each" items="rows as r"']) {
      const template = `<template ${directive}><i>x</i></template>`;
      const source = `<div>{${pattern}.test(x) && ${template}}</div>`;
      expect(lift(source)).toMatchObject({ code: source, diagnostics: [{ rule: 'directive-in-code' }] });
    }
  });

  it.each(['<b>x</b> ', ' <b>x</b>', '\n <b>x</b> ', '<b>x</b>\u00a0'])('leaves a loop with a key whose body has a space at its edge, as the key stands on the element alone: %j', (body) => {
    for (const loop of ['type="for-each" items="rows"', 'type="for-each" items="rows as row"', 'is="for-each" items="rows" item="row"']) {
      const source = `<template ${loop} key="id">${body}</template>`;
      expect(lift(source)).toMatchObject({ code: source, lossy: true, diagnostics: [{ rule: 'loop-loses-space', fragment: `<template ${loop} key="id">` }] });
    }
  });

  it.each(['{ __proto__: a }', "{ '__proto__': a }", '{ b: 1, __proto__: a }', "{ '\\u005f_proto__': a }", "{ '\\x5f_proto__': a }"])('leaves an object with a key that sets something else: %s', (value) => {
    const source = `<b>{{ ${value} }}</b>`;
    expect(lift(source)).toMatchObject({ code: source, diagnostics: [{ rule: 'no-javascript-name' }] });
  });

  it('leaves a function with a new line before its arrow, which JavaScript refuses', () => {
    for (const line of ['\n', '\r\n', '\u2028', '\u2029']) for (const name of ['a', '(a)']) {
      const source = `<b>{{ f(${name}${line}=> a) }}</b>`;
      expect(lift(source)).toMatchObject({ code: source, diagnostics: [{ rule: 'no-javascript-name' }] });
    }
    expect(lift('<b>{{ f(a =>\n a) }}</b>').code).toBe('<b>{ f(a =>\n a) }</b>'.replace('{ f(a =>\n a) }', '{f(a =>\n a)}'));
  });

  it.each(['1st.name', '-1st', '-1-2', '-010', '010', '-'])('leaves %s, which is no number and no name', (value) => {
    const source = `<b>{{${value}}}</b>`;
    expect(lift(source)).toMatchObject({ code: source, diagnostics: [{ rule: 'no-javascript-name' }] });
  });

  it.each(['" + user.x', "' + user.x", '"\\" + user.x', '"a" + "\\" + user.x \\'])('counts every word after a quote that never closes: %s', (text) => {
    const loop = `<template type="for-each" items="rows as user"><b>{{${text}}}</b></template>`;
    expect(lift(loop)).toMatchObject({ code: loop, diagnostics: [{ rule: 'loop-name-hides-page-value' }] });
  });

  it.each([' ', '\n', '\r\n  '])('reads the braces of an attribute after %j behind its `=` as those right behind it', (blank) => {
    const template = '<template is="if" condition="ok"><i>x</i></template>';
    for (const value of [template, `x > 1 && ${template}`, `'}' + (x > 1) + {}`]) {
      const [near, far] = ['', blank].map((between) => lift(`<div><p a=${between}{${value}}>t</p>{{q}}</div>`));
      expect(far).toEqual({ ...near, code: near.code.replace('a={', `a=${blank}{`) });
      expect(far.code).toContain('{q}');
    }
    const source = `<div>{ok ? <p a=${blank}{x > 1 ? '</p>' : 2}>t</p> : ${template}}</div>`;
    expect(lift(source)).toMatchObject({ code: source, diagnostics: [{ rule: 'directive-in-code' }] });
  });

  it.each(['\n  <b>x</b>\n', '\r\n\t<b>x</b> \n ', '<b> x </b>', '<b>x</b> <i>y</i>', '<b>x</b>'])('converts a loop without a name whose body has no space at its edge that JSX would show: %j', (body) => {
    const inside = body.trim();
    expect(lift(`<template type="for-each" items="rows">${body}</template>`)).toEqual({ code: `{rows.map(item => ${inside.includes('<i>') ? `<>${inside}</>` : inside})}`, lossy: false, diagnostics: [] });
  });

  it('converts a loop without a name whose body reads "@item" without quotes', () => {
    expect(lift('<template type="for-each" items="users"><b bind-text=@item.name></b></template>').code).toBe('{users.map(item => <b>{item.name}</b>)}');
  });

  it.each(['title={items}', 'title={x.itemName}', 'title={$item}', 'title="item"', 'item="x"', 'item'])('converts a loop without a name beside %s', (attribute) => {
    const body = `<b ${attribute}>`;
    expect(lift(`<template type="for-each" items="users">${body}items {{@item.name}}</b></template>`)).toEqual({ code: `{users.map(item => ${body}items {item.name}</b>)}`, lossy: false, diagnostics: [] });
  });

  it.each([
    '{ok && <template type="for-each" items="rows"><b>x</b></template>}', '{ok && <template type="for-each" items="rows as r"><b>{{@r.id}}</b></template>}', '{ok ? <template is="if" condition="a"><b>x</b></template> : null}',
    `{'<template type="for-each" items="rows">' + item + '</template>'}`, `{'<template is="if" condition="ok">x</template>'}`, `{'<b><template type="for-each" items="rows">x</template></b>'}`, `{f(<b>don't</b>, <template type="for-each" items="rows"><b>x</b></template>)}`,
    ...['typeof /}/', 'x > /[}]/.lastIndex', 'x < /}/.lastIndex', '1 - /}/.lastIndex', '2 * /}/.lastIndex', '~/}/.lastIndex', 'x in /}/', '(() => { return /}/ })()', 'f(() => /}/)', '// }\n ok', 'x // it\'s }\n'].map((value) => `{${value} && <template type="for-each" items="rows"><b>x</b></template>}`),
  ])('leaves a directive that stands in braces of JavaScript: %s', (code) => {
    const source = `<p>${code}</p>`;
    expect(lift(source)).toMatchObject({ code: source, lossy: true, diagnostics: [{ rule: 'directive-in-code' }] });
  });

  it.each(['<>a</>, {b: c/d}', '<>see http://x.y/{\n id}</>', '<>a - /{b / c}</>', '<><>a</>http://x.y/{\n id}</>'])('leaves a directive in braces of JavaScript, after a fragment: %s', (value) => {
    for (const directive of ['type="for-each" items="rows"', 'is="if" condition="ok"']) {
      const source = `<p>{f(${value}, <template ${directive}><i>z</i></template>)}</p>`;
      expect(lift(source)).toMatchObject({ code: source, diagnostics: [{ rule: 'directive-in-code' }] });
    }
  });

  it.each(['/* <b> or <> */ ok', '// <b> or <>\n ok', 'x /* <b> } */', 'x // <b> }\n', '/* <b> */ x /* </b> } */'])('leaves a directive in braces of JavaScript, after a comment with a tag in it: %j', (value) => {
    for (const directive of ['type="for-each" items="rows"', 'is="if" condition="ok"']) {
      const source = `<p>{${value} && <template ${directive}><i>z</i></template>}</p>`;
      expect(lift(source)).toMatchObject({ code: source, diagnostics: [{ rule: 'directive-in-code' }] });
    }
  });

  it.each(['/* this <div> is needed */', '/* the end of </div> */', '// this <div> is needed\n', '// the end of </div>\n', '/*\n * a <div className="a">\n * and a </p>\n */'])('leaves a directive in braces of JavaScript, after an element with the comment %j, which has a tag of its name', (comment) => {
    for (const directive of ['type="for-each" items="rows"', 'type="for-each" items="rows as r"', 'is="if" condition="ready"']) {
      const template = `<template ${directive}><b>x</b></template>`;
      for (const source of [
        `<div>{ok ? <div>{${comment}}a</div> : ${template}}</div>`,
        `<div>\n  {ok ? (\n    <div className="a">\n      {${comment}}\n      <span>text</span>\n    </div>\n  ) : (\n    ${template}\n  )}\n</div>`,
      ]) expect(lift(source)).toMatchObject({ code: source, diagnostics: [{ rule: 'directive-in-code' }] });
      // Beside that element it is converted, as without the comment.
      const page = (one: string) => `<div><div>{${comment}}a</div>${one}</div>`;
      const { code, lossy } = lift(page(template));
      expect(code).toBe(page(lift(template).code));
      expect(lossy).toBe(false);
    }
  });

  const inBranches = (second: string) => (template: string) => `<div>
  {ready ? (
    <div>
      {ok ? (
        <div>
          {/* this <div> is needed */}
          a
        </div>
      ) : (
        ${second}
        <span>b</span>
      )}
    </div>
  ) : (
    ${template}
  )}
</div>`;
  it.each([
    ['a comment to the end of its line', inBranches('// no <div> here')],
    ['another comment', inBranches('/* no <div> here */')],
    ['an end tag in a comment', inBranches('// no </div> here')],
    ['an address', (template: string) => `<p>{f(<div>{/* this <div> is needed */} See http://x.y</div>, {\n a: 1,\n }, ${template})}</p>`],
  ])('leaves a directive in braces of JavaScript, after a comment with a tag and %s', (_, page) => {
    for (const directive of ['is="if" condition="ready"', 'type="for-each" items="rows"', 'type="for-each" items="rows as r"']) {
      const source = page(`<template ${directive}><i>x</i></template>`);
      expect(lift(source)).toMatchObject({ code: source, diagnostics: [{ rule: 'directive-in-code' }] });
    }
  });

  it.each([
    ["// don't send it twice", (comment: string) => `<div\n  onClick={() => {\n    ${comment}\n    save();\n  }}\n>a</div>`],
    ["/* don't */", (comment: string) => `<div title={${comment} x}>a</div>`],
    ['/* } */', (comment: string) => `<div title={${comment} x}>a</div>`],
  ])('leaves a directive in braces of JavaScript, after the comment %s in the braces of an attribute', (comment, element) => {
    for (const directive of ['is="if" condition="ready"', 'type="for-each" items="rows"', 'type="for-each" items="rows as r"']) {
      const template = `<template ${directive}><i>x</i></template>`;
      const source = `<div>{ok ? ${element(comment)} : ${template}}</div>`;
      expect(lift(source)).toMatchObject({ code: source, diagnostics: [{ rule: 'directive-in-code' }] });
      // Between the tags of an element there it is converted.
      const page = (one: string) => `<div>{ok && <p>${element(comment)}${one}</p>}</div>`;
      expect(lift(page(template))).toMatchObject({ code: page(lift(template).code), lossy: false });
    }
  });

  it.each([
    ['a pattern with `/*`', "title={path.replace(/\\/*$/, '')}"],
    ['a pattern with `//`', 'title={/^https?:\\/\\//.test(x)}'],
    ['an address in a text', 'tip={<p>See http://x.y/a</p>}'],
    ['a template literal with `//` in another', "href={`${host ? `//${host}` : ''}/a`}"],
  ])('takes %s in the braces of an attribute for no comment', (_, attribute) => {
    for (const directive of ['is="if" condition="ready"', 'type="for-each" items="rows"', 'type="for-each" items="rows as r"']) {
      const template = `<template ${directive}><i>x</i></template>`;
      const source = `<div>{ok ? <div ${attribute}>a</div> :\n ${template}}{/* the end */}</div>`;
      expect(lift(source)).toMatchObject({ code: source, diagnostics: [{ rule: 'directive-in-code' }] });
      // Beside that element it is converted.
      const page = (one: string) => `<div><div ${attribute}>a</div>\n${one}{/* the end */}</div>`;
      expect(lift(page(template))).toMatchObject({ code: page(lift(template).code), lossy: false });
    }
  });

  it('leaves a directive in braces of JavaScript, after a comment that only a wrong pairing of the tags shows', () => {
    for (const directive of ['is="if" condition="ok"', 'type="for-each" items="rows"', 'type="for-each" items="rows as r"']) {
      const source = `{<b>{//<b>\n}</b>,/*</b>//*/<em>\n}</em>,<template ${directive}><i>x</i></template>}`;
      expect(lift(source)).toMatchObject({ code: source, diagnostics: [{ rule: 'directive-in-code' }] });
    }
  });

  it('converts a resource without an end tag beside a comment with a tag', () => {
    const page = (one: string) => `<div>{/* <i> */}${one}</div>`;
    const resource = '<template is="resource" from="r"/>';
    expect(lift(page(resource))).toMatchObject({ code: page(lift(resource).code), lossy: false });
  });

  it.each(['', '\n', '\r\n  '])('leaves a directive in braces of JavaScript, after a slash that begins the text of an element there, with %j before its `>`', (space) => {
    const source = `<p>{ok && <b a={/["]/.test(x)}${space}> / {/["]/.test(x)}t</b> + "}" + ok ? <template is="if" condition="ok"><i>z</i></template> : a / b} " </p>`;
    expect(lift(source)).toMatchObject({ code: source, diagnostics: [{ rule: 'directive-in-code' }] });
  });

  it('converts a directive after a string that ends inside of what looks like a comment', () => {
    const before = `<p>{"<!--" + x + '-->'}</p>`;
    expect(lift(`${before}<template type="for-each" items="rows"><u/></template>`)).toMatchObject({ code: `${before}{rows.map(item => <u/>)}`, diagnostics: [{ rule: 'comment-not-jsx' }] });
  });

  it('takes steady time for slashes in braces of JavaScript', () => {
    for (const part of ['=/[', `[${'=/'.repeat(90)}]`, '=/', '= / ', '//', '/*', '-/[a]']) expectSteady((length) => `{${part.repeat(length)}`, 60_000);
  }, 60_000);

  it('converts a resource in braces of JavaScript, for it gives an element', () => {
    expect(lift('<p>{ok && <template is="resource" from="r"><b>x</b></template>}</p>')).toMatchObject({ code: expect.stringContaining('{ok && <Suspense>'), lossy: false });
  });

  it.each([
    ['{x}', ''], ["{'{'}", ''], ["{'}'} {x}", ''], ["{/* don't */ x}", ''], ["{'it\\'s {'}", ''], ['{{ f({ a: 1 }) }}', ''], ['<b title="{">y</b>', ''], ["<b a={'{'}/>", ''], ['{ok && <b>', '</b>}'], ['{ok && <>', '</>}'], ['{ok && <>http://x.y</>}', ''], ['{/* <b> { */ x}', ''], ['{x // <b> {\n}', ''], ["{ok && <b>{x} don't ", '</b>}'],
    ['{/* { */ x}', ''], ['{/["]/.test(x)} "', ''], ['{!/[{"]/.test(x)} "', ''], ['{a.map((x) => /\\/"{/.test(x))} "', ''], ['{a / b} {c / d}', ''], ['{(a) / 2 + "{" + b / 2}', ''], ['{a / b} / x', ''], ['{/[/"]/.test(x)} "', ''], ["{'a' + /[\"]/.source}", ''], ['{x > /["]/.lastIndex}\n', ''], ['{a++ / b} / x', ''], ['{a-- / b} / x', ''], ['{a.of / b} / x', ''], ['{$in / b} / x', ''],
    ['{// {\n x}', ''], ["{// don't\n x} '", ''], ["{x // '{'\n}", ''], ["{'//'} {x}", ''],
  ])('converts a directive between %s and %s', (before, after) => {
    for (const directive of ['type="for-each" items="rows"', 'type="for-each" items="rows as r"', 'is="if" condition="ok"']) {
      const { code, lossy } = lift(`<p>${before}<template ${directive}><b>x</b></template>${after}</p>`);
      expect(lossy).toBe(false);
      expect(code).not.toContain('<template');
    }
  });

  it('reads a text in braces as one, after a lone quote in the braces of another tag', () => {
    const source = '<p a={/["]/}>x</p><p a={"{{q}}"}>x</p>';
    expect(lift(source)).toEqual({ code: source, lossy: false, diagnostics: [] });
  });

  it('changes nothing in the braces of an attribute', () => {
    for (const value of [`"x" + ' bind-text="b" on:click="c($event)"'`, '<i on:click="c($event)"/>']) {
      const source = `<p a={${value}}></p>`;
      expect(lift(source)).toEqual({ code: source, lossy: false, diagnostics: [] });
    }
  });

  it('begins anew at the last "{{" before a "}}"', () => {
    expect(lift('<b>{{ x {{y}}</b>')).toMatchObject({ code: '<b>{{ x {y}</b>', diagnostics: [{ rule: 'interpolation-not-read', fragment: '{{ x ' }] });
  });

  it('changes nothing in a comment', () => {
    const comment = '<!-- <template is="if" condition="ok">{{a}}</template> <b bind-text="a"></b> -->';
    expect(lift(`${comment}<b>{{a}}</b>`)).toMatchObject({ code: `${comment}<b>{a}</b>`, diagnostics: [{ rule: 'comment-not-jsx', fragment: comment }] });
  });

  it.each([
    ['<template is="if" condition=ok><b>x</b></template>', 'directive-not-read'], ['<template condition="ok" is="if"><b>x</b></template>', 'directive-not-read'], ["<template is='if' condition='ok'><b>x</b></template>", 'directive-not-read'],
    ['<template type="if" condition="ok"><b>x</b></template>', 'directive-not-read'], ['<template is="if" condition=""><b>x</b></template>', 'directive-not-read'], ['<template is="resource"><b>x</b></template>', 'directive-not-read'],
    ['<template is="if" condition="ok"><b>x</b>', 'directive-not-read'],
    ['<b on:click="save(1)"></b>', 'handler-not-read'], ['<b on:row-click="save($event)"></b>', 'handler-not-read'], ['<b on:click="a..b($event)"></b>', 'handler-not-read'], ['<b on:click="class($event)"></b>', 'handler-not-read'],
    ['<b bind-text="a">x</b>', 'bind-text-not-read'], ['<b bind-text="a"/>', 'bind-text-not-read'], ['<b bind-text="a"><i></i></b>', 'bind-text-not-read'],
    ['<b title="{{a}}"></b>', 'interpolation-in-attribute'], ["<b title='x {{a}}'></b>", 'interpolation-in-attribute'], ['<b>{{a</b>', 'interpolation-not-read'], ["<b>{{ '<i>' }}</b>", 'interpolation-not-read'],
  ])('leaves %s, and says so', (source, rule) => {
    const out = lift(source);
    expect(out.code).toBe(source);
    expect(out.diagnostics[0].rule).toBe(rule);
    expect(source).toContain(out.diagnostics[0].fragment);
  });

  it.each<[string, (length: number) => string, number]>([
    ["loops that aren't read", (n) => '<template type="for-each" items="a..b"></template>'.repeat(n), 8_000],
    ['braces without an end', (n) => '<p a={'.repeat(n), 20_000],
    ['braces in each other', (n) => '<p a={'.repeat(n) + '}'.repeat(n), 16_000],
    ['escaped quotes without an end', (n) => '<p a={\\"'.repeat(n), 16_000],
    ['escaped quotes in templates without an end', (n) => '<template a={\\"'.repeat(n), 16_000],
    ['escaped quotes with an end', (n) => `${'<p a={\\"'.repeat(n)}"`, 16_000],
    ['escaped quotes in templates with an end', (n) => `${'<template a={\\"'.repeat(n)}"`, 16_000],
    ['many escaped quotes in one text', (n) => `<p a={"${'\\"'.repeat(n)}}>`, 40_000],
    ['a condition with many blanks', (n) => `<template is="if" condition="a${' '.repeat(n)}b"></template>`, 70_000],
    ['a list with many blanks', (n) => `<template type="for-each" items="a${' '.repeat(n)}b"></template>`, 70_000],
    ['an odd number of double quotes', (n) => '<p a="'.repeat(n + 1), 20_000],
    ['both kinds of quotes', (n) => `<p '"`.repeat(n), 20_000],
    ['begun templates', (n) => '<template '.repeat(n), 16_000],
    ['begun templates with an odd number of quotes', (n) => '<template "'.repeat(n + 1), 16_000],
    ['begun comments', (n) => '<!--'.repeat(n), 20_000],
    ['begun texts in braces', (n) => '<p a={"'.repeat(n + 1), 20_000],
    ['signs for private use', (n) => '\uE000'.repeat(n), 20_000],
    ['a long path', (n) => `<b>{{${'a.'.repeat(n)}}}</b>`, 20_000],
    ['many attributes', (n) => `<p ${'a '.repeat(n)}>`, 20_000],
    ['lists in each other', (n) => `<b>{{${'[a,'.repeat(n)}}}</b>`, 20_000],
  ])('reads %s in steady time', (_name, source, length) => expectSteady(source, length));
});

/**
 * Random sources. What is lifted without a word must be JSX that shows what the templates say, and what stays must be named and be there
 * letter by letter. `CONVERTER_ROUNDS` makes more of them.
 */
describe('random sources', () => {
  const ROUNDS = Math.max(3_000, Number(process.env.CONVERTER_ROUNDS ?? 0));
  /** Random numbers that are the same on each run. */
  const randomFrom = (seed: number) => {
    let state = seed;
    const next = () => {
      state = (state + 0x6d2b79f5) | 0;
      let mixed = Math.imul(state ^ (state >>> 15), 1 | state);
      mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
      return ((mixed ^ (mixed >>> 14)) >>> 0) / 4_294_967_296;
    };
    const below = (end: number) => Math.floor(next() * end);
    return { below, one: <T,>(all: readonly T[]): T => all[below(all.length)], chance: (share: number) => next() < share };
  };
  type Random = ReturnType<typeof randomFrom>;

  const NUMBERS = ['0', '1', '2', '1.5', '.5', '5.', '1e3', '1e-3', '.5e-3', '1.5E-3', '1_000', '0x1f', '0x1e', '0b10', '0o7'];
  /** Texts that are JavaScript or nearly so. `path` gives a value of the page or of a row, as it is written in the template. */
  const expression = (random: Random, path: () => string, depth: number): string => {
    const inner = () => expression(random, path, depth - 1);
    if (depth <= 0) return random.chance(0.35) ? `${random.one(['', '', '-', '+'])}${random.one(NUMBERS)}` : random.one([path, path, path, () => "'x-y'", () => "'a || b'", () => "'it\\'s'", () => 'true', () => 'null'])();
    return random.one([
      inner, () => `${inner()}${random.one(['-', ' - ', ' -', '+', ' + ', '*', ' / ', ' % ', ' > ', ' < ', ' === ', ' !== ', '>='])}${inner()}`, () => `${random.one(['!', '-', '+', 'typeof ', '! '])}${inner()}`, () => `${random.one(['typeof', 'void', 'null ??'])}@${random.one(['name', 'user.id'])}`, () => `(${inner()})`,
      () => `${inner()} ${random.one(['&&', '||', '??'])} ${inner()}`, () => `${inner()} ? ${inner()} : ${inner()}`, () => `up(${inner()})`, () => `[${inner()}, ${inner()}].length`, () => `\`<\${${inner()}}>\``.replace(/[<>]/g, ''),
      () => `[1, 2].map((${random.one(['n', 'r', 'item', 'name', 'user'])}) => ${inner()}).join('')`, () => `{ a: ${inner()} }.a`,
    ])();
  };

  /** Only what stands in the source; `shows` gives what it must show, once with the page and once with the rows around it. */
  interface Part { html: string; shows: (rows: Record<string, unknown>) => string }
  const row = (id: number, rows: unknown[] = []) => ({ id, name: `row ${id}`, two: id, ok: id % 2 === 1, load: `load ${id}`, rows });
  const page: Record<string, unknown> = {
    ...row(0, [row(1, [row(11, [row(111)]), row(12)]), row(2, [row(21), row(22, [row(221)])])]), no: false, item: row(7, [row(71)]), user: row(8), up: (value: unknown) => `<${String(value)}>`.replace(/[<>]/g, '^'),
  };
  /** `@a.b` reads the row named `a`, else the page; `a.b` reads the page alone. */
  const valueOf = (text: string, rows: Record<string, unknown>): unknown => {
    const paths: unknown[] = [];
    const js = text.replace(/@([\w$-]+(?:\.[\w$-]+)*)/g, (_all, path: string) => {
      const [first, ...steps] = path.split('.');
      paths.push(steps.reduce<unknown>((value, step) => (value as Record<string, unknown>)[step], first in rows ? rows[first] : page[first]));
      return ` $paths[${paths.length - 1}]`;
    });
    return new Function('$paths', ...Object.keys(page), `return (${js});`)(paths, ...Object.values(page));
  };
  /** The value of a text in a template: there, `item.name-1` is one path. */
  const read = (text: string, rows: Record<string, unknown>): unknown => {
    const [, not, path] = /^(!?)\s*([A-Za-z_]\w*(?:\.[\w-]+)+)$/.exec(text) ?? [];
    if (!path?.includes('-')) return valueOf(text, rows);
    const value = path.split('.').reduce<unknown>((from, step) => (from as Record<string, unknown>)[step], page);
    return not ? !value : value;
  };
  const shown = (value: unknown): string => (Array.isArray(value) ? value.map(shown).join('') : typeof value === 'string' || typeof value === 'number' ? String(value) : '');

  const ELEMENTS = ['p', 'p', 'x-row', 'svg:path', 'menu.item', 'Row'];
  const TITLES = ['', '', ' title="a > b"', ' title="<template>"', ' title="</template>"', " title='</p>'", ' data-n={1 < 2}', ' title="it\'s"', ' data-a={"}"}', ' style={{ a: 1 }}'];
  const ALIASES = ['r', 'r', 'row', 'item', 'user', 'name', 'Row', 'menu', '$r', 'use'];

  /** Every template that `makePart` made, with its body and its end tag. */
  const templates: string[] = [];
  /** An `if` is written as `{COND && BODY}`, so a condition that is `0` or `NaN` shows, where the page shows nothing: card 8780, "Stays as it is". */
  const makePart = (random: Random, names: string[], depth: number): Part => {
    const path = () => {
      const alias = names.length && random.chance(0.6) ? `@${random.one(names)}.` : random.one(['', '', '@', 'item.', '@user.']);
      return `${alias}${random.one(['name', 'two', 'ok', 'id', 'rows.length'])}`;
    };
    const value = (levels: number) => {
      // Only what has a value: `a ?? b || c` and `--1` have none.
      for (let round = 0; round < 100; round++) {
        const own = expression(random, path, random.below(levels + 1));
        try { read(own, Object.fromEntries(names.map((name) => [name, row(1)]))); return own; } catch { /* another one */ }
      }
      throw new Error('no expression has a value');
    };
    const inside = (known = names): Part => {
      const parts = Array.from({ length: random.one([1, 1, 1, 2, 3]) }, () => makePart(random, known, depth - 1));
      const space: Part = { html: ' ', shows: () => ' ' };
      if (random.chance(0.1)) parts.unshift(space);
      if (random.chance(0.1)) parts.push(space);
      return { html: parts.map(({ html }) => html).join(''), shows: (rows) => parts.map(({ shows }) => shows(rows)).join('') };
    };
    const element = (body: Part): Part => {
      const name = random.one(ELEMENTS);
      const handler = random.chance(0.3) ? random.one(['name', 'item.name', 'user.name', 'load']) : '';
      const written = handler && random.one([` on:click="${handler}($event)"`, ` on:click='${handler}($event)'`, ` on:click=${handler}($event)`, ` on:click = "${handler}($event)"`]);
      return { html: `<${name}${random.one(TITLES)}${written}>${body.html}</${name}>`, shows: (rows) => `<${name}${handler && ` ${String(read(handler, {}))}`}>${body.shows(rows)}</${name}>` };
    };
    const text = (): Part => {
      const own = value(3);
      return { html: `{{${own}}}`, shows: (rows) => shown(read(own, rows)) };
    };
    if (depth <= 0) return random.one([text, () => ({ html: 'x', shows: () => 'x' }), () => element(text()), () => {
      const own = value(1);
      const quoted = random.one([`"${own}"`, own.includes("'") ? `"${own}"` : `'${own}'`, /^[\w@.-]+$/.test(own) ? own : `"${own}"`]);
      return { html: `<b bind-text${random.one(['=', '=', ' = '])}${quoted}></b>`, shows: (rows) => `<b>${shown(read(own, rows))}</b>` };
    }])();
    const made = random.one([
      () => element(inside()),
      () => {
        const [own, body] = [`${random.one(['', '!'])}${path()}`, inside()];
        return { html: `<template is="if" condition="${own}">${body.html}</template>`, shows: (rows) => (read(own, rows) ? body.shows(rows) : shown(read(own, rows))) };
      },
      () => {
        const [own, body] = [value(2), inside()];
        return { html: `<template is="if" condition="${own}">${body.html}</template>`, shows: (rows) => (read(own, rows) ? body.shows(rows) : shown(read(own, rows))) };
      },
      () => {
        const body = inside();
        return { html: `<template is="resource" from="@load">${body.html}</template>`, shows: (rows) => `<wait>load 0${body.shows(rows)}</wait>` };
      },
      ...Array.from({ length: 3 }, () => () => {
        const [alias, from, key] = [random.one(ALIASES), names.length && random.chance(0.7) ? `@${random.one(names)}.` : random.one(['', '@', 'item.']), random.chance(0.4)];
        const body = key ? element(inside([...names, alias])) : inside([...names, alias]);
        const list = (rows: Record<string, unknown>) => read(`${from}rows`, rows) as { id: number }[];
        return {
          html: `<template type="for-each" items="${from}rows as ${alias}"${key ? ' key="id"' : ''}>${body.html}</template>`,
          shows: (rows) => list(rows).map((each) => (key ? body.shows({ ...rows, [alias]: each }).replace(/^<[^\s>]+/, (tag) => `${tag} ${each.id}`) : body.shows({ ...rows, [alias]: each }))).join(''),
        };
      }),
    ])();
    if (made.html.startsWith('<template')) templates.push(made.html);
    return made;
  };

  const show = (jsx: string): string => {
    const { code } = transformSync(`return <>${jsx}</>;`, { loader: 'jsx', jsxFactory: 'h', jsxFragment: 'Fragment' });
    const h = (tag: string, props: Record<string, unknown> | null, ...children: unknown[]) => (tag ? `<${tag}${props?.key === undefined ? '' : ` ${props.key}`}${props?.onclick === undefined ? '' : ` ${props.onclick}`}>${shown(children)}</${tag}>` : shown(children));
    const values: Record<string, unknown> = { h, Fragment: '', Suspense: 'wait', use: (value: unknown) => value, Row: 'Row', menu: { item: 'menu.item' }, ...page };
    return new Function(...Object.keys(values), code)(...Object.values(values));
  };
  const isJsx = (jsx: string): boolean => {
    const file = ts.createSourceFile('a.jsx', `<>${jsx}</>`, ts.ScriptTarget.Latest, false, ts.ScriptKind.JSX) as ts.SourceFile & { parseDiagnostics: unknown[] };
    return file.parseDiagnostics.length === 0;
  };

  it('lift: right, or left as it is with a word on it', () => {
    let right = 0;
    for (let seed = 1; seed <= ROUNDS; seed++) {
      templates.length = 0;
      const part = makePart(randomFrom(seed), [], 1 + (seed % 4));
      const { code, lossy, diagnostics } = lift(part.html);
      const stays = diagnostics.filter(({ rule }) => rule !== 'bind-text-collapses-to-eager');
      expect(lossy).toBe(diagnostics.length > 0);
      for (const { fragment } of stays) {
        // A template stays with all that is in it.
        const kept = fragment.startsWith('<template') ? templates.filter((html) => html.startsWith(fragment)) : [fragment];
        if (!kept.some((text) => code.includes(text))) expect.fail(`seed ${seed}: ${part.html}\n${code}\nlost or changed ${fragment}`);
      }
      if (stays.length) continue;
      if (!isJsx(code)) expect.fail(`seed ${seed}: ${part.html}\nis no JSX: ${code}`);
      if (show(code) !== part.shows({})) expect.fail(`seed ${seed}: ${part.html}\n${code}\nshows ${show(code)}\nand not ${part.shows({})}`);
      right++;
    }
    expect(right).toBeGreaterThan(ROUNDS / 2);
  }, 600_000);

  it('lift: what stands beside or around a part that stays comes out as it does alone', () => {
    const KEPT = ['<template is="if" condition="a | b"><i>k</i></template>', '<template type="for-each" items="a b c"><i>k</i></template>', '<b on:click="save(1)">s</b>', '{{ a | b }}', '<b bind-text="a | b"></b>', '<template type="for-each" items="rows"><b>{{item.n}}</b></template>', '<p>{ok && <template is="if" condition="a"><b/></template>}</p>'];
    for (let seed = 1; seed <= ROUNDS; seed++) {
      const random = randomFrom(seed);
      const parts = [makePart(random, [], seed % 3).html, random.one(KEPT), makePart(random, [], seed % 3).html];
      const alone = parts.map((part) => lift(part));
      const all = lift(`<b>${parts.join('')}</b>`);
      const expected = `<b>${alone.map(({ code }) => code).join('')}</b>`;
      if (all.code !== expected) expect.fail(`seed ${seed}: ${parts.join('')}\n${all.code}\nand not ${expected}`);
      expect(all.diagnostics.length).toBe(alone.reduce((sum, { diagnostics }) => sum + diagnostics.length, 0));
      expect(all.lossy).toBe(true);
    }
  }, 600_000);

  it('lift beside lone quotes in braces: each part comes out as it does alone, or there is a word on it', () => {
    const VALUES = ["/'/", '/["]/', "/* don't */ 1", '<i>5" x</i>', "<i>don't</i>", "'}'", '"}"', '`"`', "'a'", 'x', '1 > 0', '() => 1', '<i/>'];
    const TEXTS = [['x={{q}}', 'x={q}'], ['{{q}}', '{q}'], ['={{q}}=', '={q}='], ['x', 'x'], ['}', '}'], ['{', '{'], ["don't", "don't"], ['5"', '5"'], ['<b on:click="f($event)">x</b>', '<b onclick={f}>x</b>'], ['<template is="if" condition="ok"><b>x</b></template>', '{ok && <b>x</b>}'],
      ['<template type="for-each" items="rows"><b>{{@item.id}}</b></template>', '{rows.map(item => <b>{item.id}</b>)}'],
      // Converted without a word, the page's `item` would be the row.
      ...['<b a={() => item.save()}/>', '<b {...item}>{{q}}</b>'].map((body) => Array(2).fill(`<template type="for-each" items="rows">${body}</template>`) as string[])];
    let right = 0;
    for (let seed = 1; seed <= ROUNDS * 6; seed++) {
      const random = randomFrom(seed);
      const either = (one: string, other: string) => `(?:${[one, other].map((text) => text.replace(/[\\^$.*+?()[\]{}|]/g, '\\$&')).join('|')})`;
      const make = (depth: number): string[] => {
        const parts = Array.from({ length: 1 + random.below(4) }, () => {
          if (random.chance(0.5)) { const [own, lifted] = random.one(TEXTS); return [own, lifted, either(own, lifted)]; }
          const open = `<${random.one(['p', 'i'])} ${random.one(['', 'c="d" '])}a={${random.one(VALUES)}}${random.one(['', '', ' style={{ b: 1 }}'])}`;
          if (depth === 0 || random.chance(0.4)) return [`${open}/>`, `${open}/>`, either(`${open}/>`, `${open}/>`)];
          return make(depth - 1).map((body, at) => `${at === 2 ? either(`${open}>`, `${open}>`) : `${open}>`}${body}</${open[1]}>`);
        });
        return [0, 1, 2].map((at) => parts.map((part) => part[at]).join(''));
      };
      const [source, expected, eitherWay] = make(2);
      const { code, lossy, diagnostics } = lift(source);
      expect(lossy).toBe(diagnostics.length > 0);
      if (lossy) {
        if (!new RegExp(`^${eitherWay}$`).test(code)) expect.fail(`seed ${seed}: ${source}\n${code}\nhas a part that is neither lifted nor left`);
        continue;
      }
      if (code !== expected) expect.fail(`seed ${seed}: ${source}\n${code}\nand not ${expected}`);
      right++;
    }
    expect(right).toBeGreaterThan(ROUNDS);
  }, 600_000);

  it('lift a loop without a name: `item` anywhere in its body is the row only where the source says `@item`', () => {
    const FORMS = ['{{@item.name}}', '{{x}}', '<b on:click="@item.load($event)"/>', '<i class="item" data-a={x}/>', '<b title={x}>', '</b>', '<b { ...item }/>', '<b a = {item}/>', '{ok ? <b/> : item.name}', '{ok ? <b/> : ', '}', '{', 'item', ' ...item', '(item)', '{[<i/>, item]}', ' text ', '<i a={() => item.save()}/>', '<i a={{ b: item }}/>',
      `{'<a href="' + item.url + '">x</a>'}`, '{`<a href="${item.url}">x</a>`}', '{`<a href="${item.url}">x</a>`}', '{i<item && j>2}', '{f("{{", item, "}}")}', '{/* <a b=" */ item /* "> */}', '<item-list/>', '<menu.item/>', '{[1, 2].length}', `{'<a href="' + x + '">x</a>'}`, '{i<x && j>2}', '{{ok: {a: 1}}[item.kind].a}', '{{ok: {a: 1}}.ok.a}', '{{a: {b: 1}} + item}',
      '{ok && <template type="for-each" items="rows"><b/></template>}', '{ok ? <template is="if" condition="a"><b/></template> : null}', '{ok && <p><template is="if" condition="a"><b/></template></p>}',
    ];
    const TEMPLATES = ['is="if" condition="@item.ok"', 'type="for-each" items="@item.rows"', 'type="for-each" items="rows as r"'];
    const body = (random: Random, depth: number): string => Array.from({ length: 1 + random.below(4) }, () => (depth && random.chance(0.3) ? `<template ${random.one(TEMPLATES)}>${body(random, depth - 1)}</template>` : random.one(FORMS))).join('');
    const paths = (code: string) => {
      const file = ts.createSourceFile('a.jsx', `<>${code}</>`, ts.ScriptTarget.Latest, true, ts.ScriptKind.JSX);
      let count = 0;
      const visit = (node: ts.Node) => {
        // The name of a row, a step after a dot and the name of an attribute read nothing.
        if (ts.isIdentifier(node) && node.text === 'item' && !ts.isParameter(node.parent) && !(ts.isPropertyAccessExpression(node.parent) && node.parent.name === node) && !ts.isJsxAttribute(node.parent)) count++;
        ts.forEachChild(node, visit);
      };
      visit(file);
      return count;
    };
    let right = 0;
    let broken = 0;
    for (let seed = 1; seed <= ROUNDS * 6; seed++) {
      const random = randomFrom(seed);
      const source = `<template type="for-each" items="rows">${body(random, 2)}</template>`;
      const { code, diagnostics } = lift(source);
      if (diagnostics.length) {
        for (const { rule, fragment } of diagnostics) if (rule !== 'bind-text-collapses-to-eager' && !code.includes(fragment)) expect.fail(`seed ${seed}: ${source}\n${code}\nlost ${fragment}`);
        if (code.startsWith('<template') && code !== source) expect.fail(`seed ${seed}: ${source}\nstays, but not as it was: ${code}`);
        continue;
      }
      if (!isJsx(code)) {
        // Only where the body is no JSX before it is lifted either.
        if (isJsx(source.replace(/\{\{@?[\w.]+\}\}/g, '{0}'))) expect.fail(`seed ${seed}: ${source}\nis no JSX: ${code}`);
        broken++;
        continue;
      }
      const meant = source.split('@item').length - 1;
      if (paths(code) !== meant) expect.fail(`seed ${seed}: ${source}\n${code}`);
      right++;
    }
    expect(right).toBeGreaterThan(ROUNDS / 10);
    expect(broken).toBeLessThan(ROUNDS * 3);
  }, 600_000);

  it('a text that is lifted is one expression in JavaScript', () => {
    const PARTS = ['a', 'b', 'x.y', 'this', 'null', 'typeof ', 'new ', 'import', '.meta', ' in ', 'async ', 'await ', 'class', 'let', '1', '0', '3', '.5', '1.', 'e', 'n', '_', "'s'", "'", '\\', '`', '${', '{', '}', '(', ')', '[', ']', ',', ':', '?', '?.', '.', '...', '=>', '=', '==',
      '!', '~', '+', '-', '--', '++', '*', '/', '//', '/*', '*/', '%', '<', '>', '&&', '||', '??', '&', '|', ' ', ' ', '\n', '@a', '@a.b-c', ';'];
    let lifted = 0;
    for (let seed = 1; seed <= ROUNDS * 6; seed++) {
      const random = randomFrom(seed);
      let text = seed % 3 ? expression(random, () => random.one(['a', 'b.c', '@d.e-f']), seed % 4) : '';
      if (text) {
        const at = random.below(text.length + 1);
        text = text.slice(0, at) + random.one(PARTS) + text.slice(at + random.below(2));
      } else text = Array.from({ length: 1 + random.below(6) }, () => random.one(PARTS)).join('');
      const { code, lossy } = lift(`<b bind-text="${text}"></b>`);
      if (code.includes('bind-text')) { expect(lossy).toBe(true); continue; }
      const js = code.slice('<b>{'.length, -'}</b>'.length);
      // `new Function` knows no `import.meta`; `this` can stand and can't stand in the same places.
      const strict = () => { try { new Function(`"use strict"; return [(${js.replace(/(?<![\w$.])import\s*\.\s*meta(?![\w$])/g, 'this')}\n)];`); return true; } catch { return false; } };
      if (!isJsx(code) || !strict()) expect.fail(`seed ${seed}: ${text}\nis no JavaScript: ${js}`);
      lifted++;
    }
    expect(lifted).toBeGreaterThan(ROUNDS);
  }, 600_000);

  it('lower, then lift: the same value, or left with a word on it', () => {
    let right = 0;
    for (let seed = 1; seed <= ROUNDS; seed++) {
      const random = randomFrom(seed);
      const text = expression(random, () => random.one(['two', 'id', 'name', 'ok', 'no', 'user.two', 'rows.length', 'item.name']), seed % 4);
      if (/[{}]/.test(text)) continue;
      let expected: unknown;
      try { expected = valueOf(text, {}); } catch { continue; }
      for (const [source, read] of [[`<p>{${text}}</p>`, /^<p>\{([\s\S]*)\}<\/p>$/], [`{${text} && <b>x</b>}`, /^\{([\s\S]*) && <b>x<\/b>\}$/], [`{${text} && <b class={c}>x</b>}`, /^\{([\s\S]*) && <b class=\{c\}>x<\/b>\}$/], [`{(${text}) ? <b>x</b> : null}`, /^\{([\s\S]*) && <b>x<\/b>\}$/]] as const) {
        // `lower` finds no condition with a `?` in it; that is for card xk4c7r9.
        if (source.includes('class=') && text.includes('?')) continue;
        const lowered = lower(source);
        const { code, lossy } = lift(lowered.code);
        const back = read.exec(code)?.[1];
        // In `a || b && <b>x</b>` the `&&` belongs to `b`, so that comes back as it was.
        const refused = lowered.diagnostics.some(({ rule }) => rule === 'expression-with-markup');
        if (lossy || refused) {
          if (code !== lowered.code || (refused && code !== source)) expect.fail(`seed ${seed}: ${source}\nstays, but not as it was: ${lowered.code}\n${code}`);
          continue;
        }
        const same = () => { try { return Object.is(valueOf(back!, {}), expected); } catch { return false; } };
        if (back === undefined || !same()) expect.fail(`seed ${seed}: ${source}\n${lowered.code}\n${code}`);
        right++;
      }
    }
    expect(right).toBeGreaterThan(ROUNDS / 2);
  }, 600_000);
});
