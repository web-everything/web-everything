/**
 * Unit tests for crossStrategy — the Axis-2 lowering / lifting compiler (backlog #078).
 *
 * Covers the report §4 correspondence (map⇄for-each, &&/ternary⇄if, named events, interpolation),
 * structural round-trips, and the failing-by-design LOSSY boundary (eager {x} ⇄ reactive {{x}} /
 * bind-text) — pinned so the compiler flags it instead of silently corrupting.
 */
import { describe, it, expect } from 'vitest';
import { lower, lift } from '../../../renderers/jsx/render-strategy/crossStrategy';

const norm = (s: string) => s.replace(/>\s+</g, '><').replace(/\s+/g, ' ').trim();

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

  it('keeps a loop that only reads a page value with a similar name', () => {
    expect(lift('<template type="for-each" items="users as user"><b>{{username}} {{users.length}}</b></template>').code)
      .toContain('users.map(user =>');
  });

  it.each([['{{format(@user.name)}}', '{format(@user.name)}'], ['{{format(first.user)}}', '{format(first.user)}'], ["{{format('user')}}", "{format('user')}"],
    ['{{username}}', '{username}'], ['{{user-name}}', undefined], ['{{format(user-name)}}', '{format(user-name)}']])(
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

  it.each(['\uE000', '\uE0000\uE000', '\uE000\uE001'])('leaves a character for private use where it stands: %j', (sign) => {
    const loop = '<template type="for-each" items="users.slice(0)"><i></i></template>';
    expect(lift(`<p>${sign}</p>${loop}`).code).toBe(`<p>${sign}</p>${loop}`);
    expect(lift(`<template is="if" condition="ok">${sign}</template>`).code).toBe(`{ok && <>${sign}</>}`);
    expect(lift(`<template is="if" condition="ok">${loop}</template>${sign}`).code).toBe(`{ok && ${loop}}${sign}`);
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
