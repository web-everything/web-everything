/**
 * Unit tests for crossStrategy — the Axis-2 lowering / lifting compiler (backlog #078).
 *
 * Covers the report §4 correspondence (map⇄for-each, &&/ternary⇄if, named events, interpolation),
 * structural round-trips, and the failing-by-design LOSSY boundary (eager {x} ⇄ reactive {{x}} /
 * bind-text) — pinned so the compiler flags it instead of silently corrupting.
 */
import { describe, it, expect } from 'vitest';
import { transformSync } from 'esbuild';
import { lower, lift, tagsNamed } from '../../../renderers/jsx/render-strategy/crossStrategy';

/** Throws where the text is no JSX. */
const parseJsx = (jsx: string) => transformSync(`(<>${jsx}</>);`, { loader: 'jsx', format: 'esm' });

const norm = (s: string) => s.replace(/>\s+</g, '><').replace(/\s+/g, ' ').trim();

describe('tagsNamed — literal names in regular expressions', () => {
  it.each([
    ['template', 'templates'],
    ['x-row', 'x-rows'],
    ['x.y', 'xay'],
    ['x\\d', 'x7'],
    ['x\\', 'x'],
    ['x.y\\d', 'xay7'],
    ['x[ab]', 'xa'],
    ['x(a|b)', 'xb'],
    ['x+a', 'xxa'],
    ['x?', 'x'],
    ['x*', 'xxx'],
    ['x^a$', 'xa'],
    ['x{2}', 'xx'],
  ])('matches %j literally, including both tags and the self-closing form', (name, other) => {
    const open = `<${name} title="text">`;
    const close = `</${name}>`;
    const single = `<${name}/>`;
    const source = `<${other}></${other}>${open}${close}${single}<${other}/>`;
    const matches = [...source.matchAll(tagsNamed(name))].filter((match) => match[1]);
    expect(matches.map((match) => match[1])).toEqual([open, close, single]);
  });

  it('skips literal tag text inside another opening tag', () => {
    const name = 'x.y\\d';
    const source = `<div title="<${name}></${name}>" data-note='<${name}/>'><${name}/></div>`;
    const matches = [...source.matchAll(tagsNamed(name))].filter((match) => match[1]);
    expect(matches.map((match) => match[1])).toEqual([`<${name}/>`]);
  });
});

describe('lower — vdom JSX → declarative-static', () => {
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

  it('restores earlier kept template text nested inside later kept bind-text', () => {
    const out = lift(`<b a<3 bind-text="{x:'<template type='for-each'></template>'}"></b>`);
    expect(out.code).toBe(`<b a<3>{{x:'<template type='for-each'></template>'}}</b>`);
    expect(out.code).not.toMatch(/[\uE000-\uF8FF]/);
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
      .toBe('{ok && <>{users.map(user => <>{user.name},</>)}</>}');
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
    expect(lift('<template type="for-each" items="users"><b>{{x}} item {{f({ a: 1 })}} item</b></template>').code).toContain('users.map(item =>');
    for (const quote of [`'`, '"']) expect(lift(`<template type="for-each" items="users"><b>{{f(${quote}a\\\nitem${quote})}}</b></template>`).code).toContain('users.map(item =>');
  });

  it('reads many loose braces in no time', () => {
    const loop = (body: string) => `<template type="for-each" items="users"><b>${body}</b></template>`;
    const start = performance.now();
    for (const body of ['{{'.repeat(40_000), '{{ x '.repeat(20_000), '{{}}'.repeat(20_000), '}}'.repeat(40_000)]) lift(loop(body));
    expect(performance.now() - start).toBeLessThan(300);
  });

  it.each(["`'${n}'`", "`${`'${n}'`}`", "f('`item`')", "f('item/x')", '`${@item.x}`'])('lifts a loop whose literals read no page value of its name: %s', (text) => {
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

  it.each([['{{format(@user.name)}}', '{format(@user.name)}'], ['{{format(first.user)}}', '{format(first.user)}'], ["{{format('user')}}", "{format('user')}"],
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
    expect(lift(`<template is="if" condition="ok"> ${body}\n</template>`).code).toBe(`{ok && ${body}}`);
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

  it('reads many templates in no time', () => {
    const start = performance.now();
    const open = '<template is="if" condition="ok">';
    for (const body of ['<p '.repeat(10_000), `${open}${'<p '.repeat(10_000)}</template>`, open.repeat(5_000), '</template>'.repeat(20_000), `${open}</template>`.repeat(5_000), `${open.repeat(300)}x${'</template>'.repeat(300)}`, `${open}<p>${'<p></p>'.repeat(20_000)}</p></template>`,
      `<template is="if" condition="${'('.repeat(10_000)}ok${')'.repeat(10_000)}">x</template>`]) lift(body);
    expect(performance.now() - start).toBeLessThan(1_000);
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

  it.each(['n--', '--n', 'n--m'])('{%s} comes back as text, with a word on it, and never as other JSX', (expression) => {
    const lowered = lower(`<p>{${expression}}</p>`).code;
    expect(lowered).toBe(`<p>{{ ${expression} }}</p>`);
    expect(lift(lowered)).toMatchObject({ code: lowered, diagnostics: [{ rule: 'no-javascript-name' }] });
  });

  it('a minus in a loop', () => {
    const source = '{users.map(user => <b key={user.name}>{user.tags.length-1}</b>)}';
    expect(lift(lower(source).code).code.replace(/ - /g, '-')).toBe(source);
  });
});
