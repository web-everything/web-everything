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
    ['type="for-each" items="@users as $user"', '$user'],
    ['type="for-each" items="@users as $1"', '$1'],
    ['type="for-each" items="@users as $$"', '$$'],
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

  it.each(['profile.id', 'user.profile.id', '@user.profile.id'])(
    'lifts the item-relative key path %s',
    (key) => {
      const out = lift(
        `<template type="for-each" items="@users as user" key="${key}"><div>{{@user.name}}</div></template>`
      );
      expect(out.code).toBe(
        `{users.map(user => <div key={user.profile.id}>{user.name}</div>)}`
      );
    }
  );

  it('normalizes only the complete loop alias in interpolations', () => {
    const out = lift(
      `<template type="for-each" items="@users as user"><div>{{ @user }} {{@user.name}} {{@username}} {{@user$other}}</div></template>`
    );
    expect(out.code).toBe(
      `{users.map(user => <div>{user} {user.name} {@username} {@user$other}</div>)}`
    );
  });

  it('uses bracket access for numeric key path steps', () => {
    const out = lift(
      `<template type="for-each" items="@users as user" key="@user.ids.0"><div>{{ @user.name }}</div></template>`
    );
    expect(out.code).toBe(
      `{users.map(user => <div key={user.ids["0"]}>{user.name}</div>)}`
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
