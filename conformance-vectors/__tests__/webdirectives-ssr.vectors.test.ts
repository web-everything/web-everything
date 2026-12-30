/**
 * Tests for the Web Directives SSR wire-format golden-vector suite (#2063, ratified #2030; state-token
 * slice #2065).
 *
 * WE ships NO SSR renderer (#6) — the FUI Node reference renderer (#2064) is the oracle, and the vectors
 * are the language-agnostic contract every renderer conforms to. So — unlike the webdocs suite, whose
 * expected outputs are re-derived by a test-local reference of a pure mapping — these goldens are the
 * hand-authored expected *bytes* a renderer is graded against. This suite therefore gates (1) the suite
 * passes the structural + grammar validator, (2) it covers every axis #2063 codifies, (3) the
 * validator rejects malformed / grammar-violating corpora, and (4) the #2065 state-token contract —
 * `count` + `key-hash` on `for-each` markers — is present in every relevant golden.
 *
 * The byte-exact space-padding of the markers is the load-bearing invariant: every `expectedHtml` open and
 * close marker has exactly one ASCII space inside each delimiter, asserted directly below.
 */
import { readFileSync } from 'node:fs';
import { describe, it, expect } from 'vitest';
import {
  assertSsrWireSuite,
  SsrWireSchemaError,
  djb2KeyHash,
  webdirectivesSsrSuite,
} from '../index.js';
import { NOT_IN_TYPE_FORM, typeForms } from '../webdirectives-ssr.vectors.js';

describe('Web Directives SSR wire-format golden vectors (#2063)', () => {
  it('the suite is well-formed', () => {
    expect(() => assertSsrWireSuite(webdirectivesSsrSuite)).not.toThrow();
    expect(webdirectivesSsrSuite.standard).toBe('webdirectives');
    expect(webdirectivesSsrSuite.contract).toBe('@webeverything/contracts/webdirectives');
    expect(webdirectivesSsrSuite.vectors.length).toBeGreaterThanOrEqual(5);
  });

  it('covers the codified directive axes (for-each keyed, if both branches, switch, resource, defer, state-tokens)', () => {
    const ids = webdirectivesSsrSuite.vectors.map((v) => v.id);
    for (const frag of [
      'webdirectives-ssr/for-each/',
      'webdirectives-ssr/if/',
      'webdirectives-ssr/switch/',
      'webdirectives-ssr/resource-loader/',
      'webdirectives-ssr/defer/',
      'webdirectives-ssr/state-tokens/',
    ]) {
      expect(ids.some((id) => id.startsWith(frag)), frag).toBe(true);
    }
  });

  it('has a `type` twin, with the same data and result, for every `is` case', () => {
    const { vectors, refusals, typeVectors, typeRefusals } = webdirectivesSsrSuite;
    for (const [older, typed] of [[vectors, typeVectors!], [refusals!, typeRefusals!]] as const) {
      const byId = new Map(typed.map((c) => [c.id, c]));
      for (const c of older) {
        if (Object.prototype.hasOwnProperty.call(NOT_IN_TYPE_FORM, c.id)) continue;
        const id = c.id.replace('webdirectives-ssr/', 'webdirectives-ssr/type/');
        const { input, ...rest } = byId.get(id)!;
        const { input: olderInput, ...olderRest } = c;
        expect(rest, id).toEqual({ ...olderRest, id });
        expect(input.startsWith('<template type="'), id).toBe(true);
      }
    }
  });

  it('writes the `type` cases the way the client writes a directive', () => {
    const { typeVectors, typeRefusals } = webdirectivesSsrSuite;
    for (const c of [...typeVectors!, ...typeRefusals!]) {
      expect(c.input, c.id).not.toMatch(/<case |<placeholder>|<content>|type="[^"]*:/);
      if (c.input.startsWith('<template type="switch"')) expect(c.input, c.id).toMatch(/^<template type="switch" match="/);
      // In a row, a bare name is read from the page, so only the case that says so has one.
      if (c.input.startsWith('<template type="for-each"') && !/\/(named-item|context-path|row-name-covers-page)$/.test(c.id))
        expect(c.input, c.id).not.toMatch(/\{\{\w+\}\}/);
    }
    expect(typeVectors!.filter((v) => v.input.startsWith('<template type="resource-loader"'))).toHaveLength(2);
  });

  it('says in the harness contract that a run without the `type` lists has not graded the `type` rule', () => {
    const contract = readFileSync('conformance-vectors/webdirectives-ssr-harness-contract.md', 'utf8');
    expect(contract).toContain('MUST report `typeVectors: not graded` and `typeRefusals: not graded`');
    expect(contract).toContain('MUST NOT claim the `type` rule');
  });

  it('leaves `is=` inside a `type` case only where the case is about it', () => {
    const { typeVectors, typeRefusals } = webdirectivesSsrSuite;
    const held = [...typeVectors!, ...typeRefusals!].filter((c) => /<template [^>]*\bis=/.test(c.input));
    expect(held.map((c) => c.id.replace('webdirectives-ssr/type/', '')).sort()).toEqual([
      'if/inner-template-unread', // author content, passed through unread
      'if/type-leads-over-is',
      'if/typed-inner-template-unread',
    ]);
  });

  it('grades `<template default>` with a hit, without one, and with no value', () => {
    const ids = webdirectivesSsrSuite.typeVectors!.map((v) => v.id);
    for (const name of ['default-taken', 'case-over-default', 'missing-value-default', 'no-match-no-default'])
      expect(ids).toContain(`webdirectives-ssr/type/switch/${name}`);
    expect(webdirectivesSsrSuite.typeRefusals!.map((r) => r.id)).toContain('webdirectives-ssr/type/refused/default-not-taken');
  });

  it('grades own entries, in output and in a condition, and the row that covers the page', () => {
    const byId = new Map(webdirectivesSsrSuite.typeVectors!.map((v) => [v.id.replace('webdirectives-ssr/type/', ''), v]));
    for (const id of [
      'if/own-entries-only', 'if/own-entry-with-such-a-name', 'for-each/own-entries-in-a-row',
      'if/list-length-and-positions', 'if/text-has-no-length-or-positions', 'for-each/row-name-covers-page',
      'if/not-an-entry-constructor', 'if/not-an-entry-state-__proto__', 'if/condition-list-length',
      'if/condition-text-length', 'if/negated-true', 'switch/null-value-default', 'switch/empty-text-case',
    ])
      expect(byId.has(id), id).toBe(true);
    for (const id of ['for-each/context-path', 'for-each/row-name-covers-page'])
      expect(byId.get(id)!.expectedHtml, id).not.toContain('PAGE');
  });

  it('holds 38 `is` vectors and 32 refusals', () => {
    // Cases that have a twin; one named in `NOT_IN_TYPE_FORM` is not counted.
    const twinned = (list: ReadonlyArray<{ readonly id: string }>) =>
      list.filter((c) => !Object.prototype.hasOwnProperty.call(NOT_IN_TYPE_FORM, c.id)).length;
    expect([twinned(webdirectivesSsrSuite.vectors), twinned(webdirectivesSsrSuite.refusals!)]).toEqual([38, 32]);
  });

  it('carries the key hash of the named-item case', () => {
    const v = webdirectivesSsrSuite.typeVectors!.find((x) => x.id === 'webdirectives-ssr/type/for-each/named-item')!;
    expect(v.expectedHtml).toContain(`key-hash="${djb2KeyHash('1')}"`);
  });

  it('gives `type` the lead on a template that carries both', () => {
    const v = webdirectivesSsrSuite.typeVectors!.find((x) => x.id === 'webdirectives-ssr/type/if/type-leads-over-is')!;
    expect(v.input).toContain('type="if" is="for-each"');
    expect(v.expectedHtml.startsWith('<!-- control:if condition="show" -->')).toBe(true);
    expect(v.expectedHtml).not.toMatch(/\b(?:is|type)=|for-each/);
  });

  it('judges the spelling by the outer template, not by one inside it', () => {
    const [older] = webdirectivesSsrSuite.vectors;
    const input = '<template is="if" condition="a"><template type="unknown">{{a}}</template></template>';
    const suite = { ...webdirectivesSsrSuite, typeRefusals: undefined };
    expect(() => assertSsrWireSuite({ ...suite, typeVectors: [{ ...older, id: 'x', input }] })).toThrow(SsrWireSchemaError);
    const refusal = { ...webdirectivesSsrSuite.refusals![0], id: 'y', input };
    expect(() => assertSsrWireSuite({ ...webdirectivesSsrSuite, typeRefusals: [refusal] })).toThrow(SsrWireSchemaError);
  });

  it('gives every `is` case a `type` twin, or names it with a reason', () => {
    const { vectors, refusals } = webdirectivesSsrSuite;
    expect(typeForms(vectors).unlisted).toEqual([]);
    expect(typeForms(refusals!).unlisted).toEqual([]);
    const ids = [...vectors, ...refusals!].map((c) => c.id);
    for (const [id, reason] of Object.entries(NOT_IN_TYPE_FORM)) {
      expect(ids).toContain(id);
      expect(reason.trim()).not.toBe('');
      // Only a case that cannot be rewritten may be named: an ordinary one would lose its twin unseen.
      expect(typeForms([...vectors, ...refusals!].filter((c) => c.id === id), {}).typed, id).toEqual([]);
    }
  });

  it('does not throw for a source with no `type` form, and reports it until it is listed', () => {
    const cases = [
      { id: 'webdirectives-ssr/x/comment', input: '<!-- control:if condition="a" -->{{a}}<!-- /control:if -->' },
      { id: 'webdirectives-ssr/x/no-entry', input: '<template is="toString">{{a}}</template>' },
    ];
    expect(typeForms(cases)).toEqual({ typed: [], unlisted: cases.map((c) => c.id) });
    const listed = { [cases[0].id]: 'a comment directive', [cases[1].id]: 'no entry' };
    expect(typeForms(cases, listed)).toEqual({ typed: [], unlisted: [] });
  });

  it('refuses a name it does not know, an unclosed template, and `is` beside `type`', () => {
    const [older] = webdirectivesSsrSuite.vectors;
    const [typed] = webdirectivesSsrSuite.typeVectors!;
    const suite = { ...webdirectivesSsrSuite, typeRefusals: undefined };
    for (const input of [
      '<template is="nope">{{a}}</template>',
      '<template is="">{{a}}</template>',
      '<template is="if" condition="a"><p>{{a}}</p>',
      '<template is="if" type="for-each" condition="a">{{a}}</template>',
    ]) {
      expect(() => assertSsrWireSuite({ ...suite, vectors: [{ ...older, input }] }), input).toThrow(SsrWireSchemaError);
    }
    for (const input of ['<template type="resource:loader">{{a}}</template>', '<template type="">{{a}}</template>']) {
      expect(() => assertSsrWireSuite({ ...suite, typeVectors: [{ ...typed, input }] }), input).toThrow(SsrWireSchemaError);
    }
  });

  it('sees `type` without a value, and pairs templates outside comments and quoted values', () => {
    const [older] = webdirectivesSsrSuite.vectors;
    const suite = { ...webdirectivesSsrSuite, typeRefusals: undefined };
    const load = (input: string) => () => assertSsrWireSuite({ ...suite, vectors: [{ ...older, input }] });
    for (const input of [
      '<template is="if" type>{{a}}</template>',
      '<template is="if" TYPE condition="a">{{a}}</template>',
      '<template is="if"><!-- </template> -->',
      '<template is="if"><b title="</template>">{{a}}</b>',
      '<template is="if"></template></template><template>',
      '<template is="if"><!-- </template>',
      '<template is="if"><textarea></template></textarea>',
      '<template is="if"><textarea\u00a0></template></textarea></template>',
      '<template is="if"><noscript></template></noscript>',
      '<template is="if"><svg><![CDATA[ > </template>]]></svg>',
      '<template is="if"><script>"</template>"</script>',
      '<template is="if"><textarea></template>',
      '<template is="if"><textarea></textarea x="></template></textarea></template>',
      '<template is="if"><script></SCRIPT x="></template></script></template>',
      '<template is="if"><script><!--<script></script></template>',
      '<template is="if"><script><!--<script></script></template></script>',
      '<template is="if"><svg><title></template></title></svg>',
      '<template is="if"><select><xmp><template></xmp></select></template>',
      '<template is="if"><math><style></template></style></math></template>',
      '<template is="if"><textarea></textarea data-x="</template>">',
      '<template is="if"><textarea></textarea data-x="></template>',
    ]) expect(load(input), input).toThrow(SsrWireSchemaError);
    for (const input of [
      '<template is="if" data-type="x">{{a}}</template>',
      '<template is="if"><!-- <template> -->{{a}}</template>',
      '<template is="if"><textarea title=">"><!--</textarea>{{a}}</template>',
      '<template is="if"><TITLE><template></title >{{a}}</template>',
      '<template is="if"><textarea></textarea data-x="<template>">{{a}}</template>',
      '<template is="if"><style>/* <template> </styled> */</style>{{a}}</template>',
      '<template is="if"><b title="<template>">{{a}}</b></template>',
      '<template is="if"><p>10\u00a0€, 1\u202f000</p></template>',
      '<template is="if"><b title="a\u00a0b">{{a}}</b></template>',
    ]) expect(load(input), input).not.toThrow();
  });

  it('holds a listed comment directive to both of its markers, and to a source that is not its output', () => {
    const [older] = webdirectivesSsrSuite.vectors;
    const id = 'webdirectives-ssr/x/listed';
    const names = NOT_IN_TYPE_FORM as Record<string, string>;
    const load = (input: string) => () =>
      assertSsrWireSuite({ ...webdirectivesSsrSuite, vectors: [{ ...older, id, input }] });
    names[id] = 'a comment directive';
    try {
      expect(load('<!-- control:if condition="a" -->{{a}}<!-- /control:if -->')).not.toThrow();
      for (const input of [
        '<!-- control:if condition="a" {{a}}',
        '<!-- control:if condition="a" -->{{a}}',
        '<!-- control:if condition="a" {{a}}<!-- /control:if -->',
        '<!-- control:if condition="a" -->{{a}}<!-- /control:switch -->',
        older.expectedHtml,
      ]) expect(load(input), input).toThrow(SsrWireSchemaError);
    } finally {
      delete names[id];
    }
  });

  it('holds each list to its own spelling', () => {
    const [older] = webdirectivesSsrSuite.vectors;
    const [typed] = webdirectivesSsrSuite.typeVectors!;
    const suite = { ...webdirectivesSsrSuite, typeRefusals: undefined };
    expect(() => assertSsrWireSuite({ ...suite, typeVectors: [{ ...older, id: 'x' }] })).toThrow(SsrWireSchemaError);
    expect(() => assertSsrWireSuite({ ...suite, vectors: [typed], typeVectors: undefined })).toThrow(SsrWireSchemaError);
    expect(() => assertSsrWireSuite({ ...suite, typeVectors: [] })).toThrow(SsrWireSchemaError);
  });

  it('every marker in every golden has exactly one ASCII space inside each delimiter (normative padding)', () => {
    for (const v of webdirectivesSsrSuite.vectors) {
      for (const m of v.expectedHtml.matchAll(/<!--([\s\S]*?)-->/g)) {
        const body = m[1];
        expect(body.startsWith(' '), `${v.id}: leading space in "${m[0]}"`).toBe(true);
        expect(body.endsWith(' '), `${v.id}: trailing space in "${m[0]}"`).toBe(true);
        // Single-line markers: no double-space padding, no tabs/newlines inside the delimiter.
        expect(/^ [^\n\t]* $/.test(body), `${v.id}: single-line, single-space padding in "${m[0]}"`).toBe(true);
      }
    }
  });

  const directives = [...new Set(webdirectivesSsrSuite.vectors.flatMap((v) => /^<template is="([^"]+)"/.exec(v.input)?.[1] ?? []))];
  it.each(directives)('every interpolating directive has a metacharacter escaping golden: %s', (directive) => {
    const vectors = webdirectivesSsrSuite.vectors.filter((v) => v.input.startsWith(`<template is="${directive}"`));
    const interpolating = vectors.filter((v) => /{{[^}]+}}/.test(v.input));
    expect(interpolating.length, `${directive}: add an interpolating case before claiming escaping coverage`).toBeGreaterThan(0);
    const covered = interpolating.filter((v) => {
      // for-each expressions resolve against each item; other directives use the render context.
      const items = v.data[/\bitems="([^"]+)"/.exec(v.input)?.[1] ?? ''];
      const contexts = directive === 'for-each' && Array.isArray(items) ? items : [v.data];
      const paths = [...v.input.matchAll(/{{\s*([\w.]+)\s*}}/g)].map((m) => m[1].split('.'));
      return paths.some((path) => contexts.some((context) => {
        const value = path.reduce<unknown>((current, key) =>
          current !== null && typeof current === 'object' ? (current as Record<string, unknown>)[key] : undefined, context);
        if (typeof value !== 'string' || !['&', '<', '>', '"', "'"].every((c) => value.includes(c))) return false;
        const escaped = value.replace(/[&<>"'\r]/g, (c) =>
          ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;', '\r': '&#13;' })[c]!);
        expect(v.expectedHtml, v.id).toContain(escaped);
        expect(v.expectedHtml, v.id).not.toContain(value);
        return true;
      }));
    });
    expect(covered.length, `${directive}: missing interpolated data containing &, <, >, double and single quotes`).toBeGreaterThan(0);
  });

  it('expression-like values and keys are emitted verbatim without a second interpolation pass', () => {
    const vector = webdirectivesSsrSuite.vectors.find((v) => v.id === 'webdirectives-ssr/for-each/expression-like-data')!;
    expect(vector).toBeDefined();
    expect(vector.data).toEqual({
      users: [{ id: '{{otherField}}', name: '{{otherField}}', left: '{', right: '{otherField}}', otherField: 'SECOND_PASS' }],
      otherField: 'SECOND_PASS',
    });
    expect(vector.expectedHtml).toBe(
      `<!-- control:for-each items="users" key="id" count="1" key-hash="${djb2KeyHash('{{otherField}}')}" -->\n` +
      '<p title="{{otherField}}" data-key="{{otherField}}">{{otherField}}|{{otherField}}</p>\n<!-- /control:for-each -->',
    );
    expect(vector.expectedHtml).not.toContain('SECOND_PASS');
  });

  it('every keyed for-each item carries a data-key attribute (the only key channel)', () => {
    const feKeyed = webdirectivesSsrSuite.vectors.find(
      (v) => v.id === 'webdirectives-ssr/for-each/keyed-items-expanded',
    );
    expect(feKeyed).toBeDefined();
    // Two item rows, each with a data-key; keys are never in the comment text.
    expect((feKeyed!.expectedHtml.match(/data-key="/g) ?? []).length).toBe(2);
    expect(feKeyed!.expectedHtml).not.toMatch(/<!--[^>]*data-key/);
  });

  it('a false `if` and an empty `for-each` emit paired markers with no body content (zero-JS baseline)', () => {
    const falseIf = webdirectivesSsrSuite.vectors.find((v) => v.id === 'webdirectives-ssr/if/false-branch-empty-markers');
    expect(falseIf!.expectedHtml).toBe('<!-- control:if condition="isAdmin" -->\n<!-- /control:if -->');
  });

  // #2065 — state-token layout assertions
  it('every `control:for-each` golden open marker carries `count` (item count) state token', () => {
    const forEachVectors = webdirectivesSsrSuite.vectors.filter((v) =>
      v.expectedHtml.startsWith('<!-- control:for-each'),
    );
    expect(forEachVectors.length).toBeGreaterThan(0);
    for (const v of forEachVectors) {
      expect(v.expectedHtml, `${v.id}: missing count token`).toMatch(/\bcount="\d+"/);
    }
  });

  it('non-empty `control:for-each` golden open markers carry a `key-hash` state token (DJB2 of data-key sequence)', () => {
    const feKeyed = webdirectivesSsrSuite.vectors.find(
      (v) => v.id === 'webdirectives-ssr/for-each/keyed-items-expanded',
    );
    expect(feKeyed).toBeDefined();
    expect(feKeyed!.expectedHtml).toMatch(/\bkey-hash="[0-9a-f]{8}"/);
    // Verify the hash matches DJB2 of the comma-joined data-key values.
    const keys = [...feKeyed!.expectedHtml.matchAll(/\bdata-key="([^"]*)"/g)].map((m) => m[1]);
    const expected = djb2KeyHash(keys.join(','));
    expect(feKeyed!.expectedHtml).toContain(`key-hash="${expected}"`);
  });

  it('hashes the keys before escaping: the hash of the escaped keys is refused (#3534)', () => {
    const v = webdirectivesSsrSuite.vectors.find((x) => x.id === 'webdirectives-ssr/for-each/values-and-keys-escaped')!;
    expect(v.expectedHtml).toContain(`key-hash="${djb2KeyHash('k"<1>,k\'&2')}"`);
    const wrong = djb2KeyHash('k&quot;&lt;1&gt;,k&#39;&amp;2');
    const bad = { ...v, expectedHtml: v.expectedHtml.replace(/key-hash="[0-9a-f]{8}"/, `key-hash="${wrong}"`) };
    expect(() => assertSsrWireSuite({ ...webdirectivesSsrSuite, vectors: [bad] })).toThrow(SsrWireSchemaError);
  });

  it('reads an escaped key back once: a key that looks escaped keeps its own hash (#3534)', () => {
    const v = {
      id: 'x',
      description: 'x',
      input: '<template is="for-each" items="a" key="id"><p>{{id}}</p></template>',
      data: { a: [{ id: '&lt;' }] },
      expectedHtml:
        `<!-- control:for-each items="a" key="id" count="1" key-hash="${djb2KeyHash('&lt;')}" -->\n` +
        '<p data-key="&amp;lt;">&amp;lt;</p>\n<!-- /control:for-each -->',
    };
    expect(() => assertSsrWireSuite({ ...webdirectivesSsrSuite, vectors: [v] })).not.toThrow();
  });

  it('refuses a `data-key` that is not escaped, or escaped with another spelling (#3534)', () => {
    const v = webdirectivesSsrSuite.vectors.find((x) => x.id === 'webdirectives-ssr/for-each/values-and-keys-escaped')!;
    for (const written of ['k&quot;<1>', 'k&#34;&lt;1&gt;']) {
      const bad = { ...v, expectedHtml: v.expectedHtml.replace('k&quot;&lt;1&gt;', written) };
      expect(bad.expectedHtml, written).not.toBe(v.expectedHtml);
      expect(() => assertSsrWireSuite({ ...webdirectivesSsrSuite, vectors: [bad] }), written).toThrow(/is not escaped/);
    }
  });

  it.each(['a\rb', 'a\r\nb', 'a\r\rb'])('preserves CR in parsed keys and the resume hash: %j', (key) => {
    const keys = [key, 'a\nb', 'a&#13;b'];
    const vector = {
      id: 'webdirectives-ssr/for-each/cr-regression',
      description: 'CR is a character reference; LF and literal entity text retain their identity.',
      input: '<template is="for-each" items="xs" key="id"><p>{{id}}</p></template>',
      data: { xs: keys.map((id) => ({ id })) },
      expectedHtml:
        `<!-- control:for-each items="xs" key="id" count="3" key-hash="${djb2KeyHash(keys.join(','))}" -->\n` +
        keys.map((id) => `<p data-key="${id.replace(/&/g, '&amp;').replace(/\r/g, '&#13;')}">key</p>\n`).join('') +
        '<!-- /control:for-each -->',
    };
    const parsed = document.createElement('div');
    parsed.innerHTML = vector.expectedHtml;
    const parsedKeys = [...parsed.querySelectorAll('p')].map((p) => p.getAttribute('data-key')!);
    expect(parsedKeys).toEqual(keys);
    expect(new Set(parsedKeys).size).toBe(keys.length);
    expect(vector.expectedHtml).toContain(`key-hash="${djb2KeyHash(parsedKeys.join(','))}"`);
    expect(() => assertSsrWireSuite({ ...webdirectivesSsrSuite, vectors: [vector] })).not.toThrow();

    const rawCr = { ...vector, expectedHtml: vector.expectedHtml.replace(/&#13;/g, '\r') };
    expect(() => assertSsrWireSuite({ ...webdirectivesSsrSuite, vectors: [rawCr] })).toThrow(/is not escaped/);
    for (const spelling of ['&#xD;', '&#013;']) {
      const noncanonical = { ...vector, expectedHtml: vector.expectedHtml.replace(/&#13;/g, spelling) };
      expect(() => assertSsrWireSuite({ ...webdirectivesSsrSuite, vectors: [noncanonical] })).toThrow(/is not escaped/);
    }
  });

  it('the CR goldens preserve original data in text, attributes and parsed keys', () => {
    const list = webdirectivesSsrSuite.vectors.find((v) => v.id === 'webdirectives-ssr/for-each/carriage-returns-preserved')!;
    const keys = ['a\rb', 'a\nb', 'a\r\nb', 'a&#13;b'];
    expect(list.data).toEqual({ xs: keys.map((id) => ({ id })) });
    expect(list.expectedHtml).not.toContain('\r');
    const parsed = document.createElement('div');
    parsed.innerHTML = list.expectedHtml;
    const rows = [...parsed.querySelectorAll('p')];
    expect(rows.map((p) => p.getAttribute('data-key'))).toEqual(keys);
    expect(rows.map((p) => p.getAttribute('title'))).toEqual(keys);
    expect(rows.map((p) => p.textContent)).toEqual(keys);
    expect(list.expectedHtml).toContain(`key-hash="${djb2KeyHash(keys.join(','))}"`);
    const normalizedHash = djb2KeyHash(keys.map((key) => key.replace(/\r\n?/g, '\n')).join(','));
    const normalized = { ...list, expectedHtml: list.expectedHtml.replace(/key-hash="[0-9a-f]{8}"/, `key-hash="${normalizedHash}"`) };
    expect(() => assertSsrWireSuite({ ...webdirectivesSsrSuite, vectors: [normalized] })).toThrow(/does not match DJB2/);

    const branch = webdirectivesSsrSuite.vectors.find((v) => v.id === 'webdirectives-ssr/if/carriage-returns-preserved')!;
    expect(branch.data).toEqual({ show: true, note: '\r|\n|\r\n|&#13;' });
    expect(branch.expectedHtml).not.toContain('\r');
    parsed.innerHTML = branch.expectedHtml;
    expect(parsed.querySelector('p')!.getAttribute('title')).toBe(branch.data.note);
    expect(parsed.querySelector('p')!.textContent).toBe(branch.data.note);
  });

  it.each(['a\nb', 'a\tb', 'a\u2028b', '`"\'--../\u200bＡ', '&amp;#13;', '😀\uFFFD'])('preserves other key text without normalization: %j', (key) => {
    const written = key.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
    const vector = {
      id: 'webdirectives-ssr/for-each/unchanged-text',
      description: 'Only the six specified characters are replaced.',
      input: '<template is="for-each" items="xs" key="id"><p>{{id}}</p></template>',
      data: { xs: [{ id: key }] },
      expectedHtml:
        `<!-- control:for-each items="xs" key="id" count="1" key-hash="${djb2KeyHash(key)}" -->\n` +
        `<p data-key="${written}">key</p>\n<!-- /control:for-each -->`,
    };
    expect(() => assertSsrWireSuite({ ...webdirectivesSsrSuite, vectors: [vector] })).not.toThrow();
  });

  it.each(['a\u0000b', 'a\uD800b', 'a\uDC00b'])('rejects keys HTML cannot preserve: %j', (key) => {
    const vector = {
      id: 'webdirectives-ssr/for-each/unrepresentable-key',
      description: 'HTML replaces NUL and isolated surrogates, collapsing distinct key identities.',
      input: '<template is="for-each" items="xs" key="id"><p>{{id}}</p></template>',
      data: { xs: [{ id: key }] },
      expectedHtml:
        `<!-- control:for-each items="xs" key="id" count="1" key-hash="${djb2KeyHash(key)}" -->\n` +
        `<p data-key="${key}">key</p>\n<!-- /control:for-each -->`,
    };
    expect(() => assertSsrWireSuite({ ...webdirectivesSsrSuite, vectors: [vector] })).toThrow(/HTML cannot preserve/);
  });

  it('quotes an initially unquoted data attribute whose value contains spaces (#3534)', () => {
    const branch = webdirectivesSsrSuite.vectors.find((v) => v.id === 'webdirectives-ssr/if/value-escaped')!;
    expect(branch.input).toBe('<template is="if" condition="show"><p title={{note}}>{{note}}</p></template>');
    expect((branch.data as { note: string }).note).toContain(' ');
    expect(branch.expectedHtml).toBe(
      '<!-- control:if condition="show" -->\n' +
      '<p title="&lt;b title=&quot;x&quot;&gt;A &amp; B&#39;s&lt;/b&gt;">' +
      '&lt;b title=&quot;x&quot;&gt;A &amp; B&#39;s&lt;/b&gt;</p>\n' +
      '<!-- /control:if -->',
    );
  });

  it('the two escaping goldens are exactly their data, escaped once (#3534)', () => {
    const esc = (s: string) =>
      s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
    const golden = (id: string) => webdirectivesSsrSuite.vectors.find((x) => x.id === id)!;

    const list = golden('webdirectives-ssr/for-each/values-and-keys-escaped');
    const users = (list.data as { users: { id: string; name: string }[] }).users;
    const rows = users.map((u) => `<div class="user-row" title="${esc(u.name)}" data-key="${esc(u.id)}">${esc(u.name)}</div>\n`);
    const hash = djb2KeyHash(users.map((u) => u.id).join(','));
    expect(list.expectedHtml).toBe(
      `<!-- control:for-each items="users" key="id" count="2" key-hash="${hash}" -->\n${rows.join('')}<!-- /control:for-each -->`,
    );

    const branch = golden('webdirectives-ssr/if/value-escaped');
    const note = esc((branch.data as { note: string }).note);
    expect(branch.expectedHtml).toBe(
      `<!-- control:if condition="show" -->\n<p title="${note}">${note}</p>\n<!-- /control:if -->`,
    );
  });

  it('writes no refused address, and writes a kept one as it is, escaped once', () => {
    const golden = (id: string) => webdirectivesSsrSuite.vectors.find((x) => x.id === `webdirectives-ssr/if/${id}`)!;
    for (const id of ['address-scheme-refused', 'address-other-attributes', 'address-route-link-refused'])
      expect(golden(id).expectedHtml, id).not.toMatch(/(?:href|action|src|poster|route:link)=/);
    expect(golden('address-route-link-kept').expectedHtml).toContain('route:link="/users/1"');
    const kept = golden('address-kept');
    const written = [...kept.expectedHtml.matchAll(/href="([^"]*)"/g)].map((m) => m[1]);
    const { show: _show, ...values } = kept.data;
    expect(written).toEqual(Object.values(values).map((x) => String(x).replace(/&/g, '&amp;')));
  });

  it('writes a marker option that a browser cannot end early, and that reads back as the author wrote it', () => {
    const value = (html: string, selector: string) => {
      const doc = new DOMParser().parseFromString(html, 'text/html');
      return doc.querySelector(selector)!.getAttribute('note');
    };
    for (const [id, exact, meant] of [
      ['marker-option-cannot-end-marker', String.raw`<!-- control:if condition="show" note="-&#45;&gt;&lt;img src=&quot;x&quot;&gt; -&#45;!&gt; -&#45;&#45; a&amp;b &copy; &amp;copy x &#38; &quot;" -->`, '--><img src="x"> --!> --- a&b \u00a9 &copy x & "'],
      ['marker-option-one-line', String.raw`<!-- control:if condition="show" note="a&#9;b&#10;c&#10;d&#10;e  it's" lazy="" -->`, 'a\tb\nc\nd\ne  it\'s'],
    ]) {
      const golden = webdirectivesSsrSuite.vectors.find((x) => x.id === `webdirectives-ssr/if/${id}`)!;
      const [marker, ...rest] = golden.expectedHtml.split('\n');
      expect(marker, id).toBe(exact);
      const written = /^<!-- control:if condition="show" note="([^"]*)"(?: lazy="")? -->$/.exec(marker)?.[1];
      expect(written, id).toBeDefined();
      expect(written, id).not.toMatch(/[<>\t\r]|--/);
      expect(value(`<i note="${written}"></i>`, 'i'), id).toBe(meant);
      expect(rest, id).toEqual(['<p>ok</p>', '<!-- /control:if -->']);
    }
  });

  it('covers every kind of place that takes no value, and judges the template and not the data', () => {
    const refused = webdirectivesSsrSuite.refusals!;
    const inputs = refused.map((r) => r.input).join('\n');
    for (const place of [
      '<{{x}}>', '<b {{x}}=', '<script>{{x}}', '<style>{{x}}', '<!-- {{x}}', 'ONCLICK="{{x}}"', 'srcdoc="{{x}}"',
      '<script src="{{x}}"', '<embed src="{{x}}"', '<object data="{{x}}"', '<base href="{{x}}"', '<link href="{{x}}"',
      '<script href="{{x}}"', '<script xlink:href="{{x}}"', 'content="{{x}}" http-equiv=',
      '<use href="{{x}}', '<use xlink:href="{{x}}"', '<use href="/&#105;/{{x}}"', '<use href="/&#x69;/{{x}}"', '<plaintext></plaintext><b>{{x}}', '{{x}}</b><plaintext>', '<plaintext></template><b>{{x}}', 'attributeName="{{x}}"', ' to="{{x}}"', ' from="{{x}}"', ' by="{{x}}"', ' values="{{x}}"',
    ]) expect(inputs, place).toContain(place);
    expect(refused.some((r) => r.data.show === false)).toBe(true);
    expect(refused.some((r) => r.input.includes('{{missing}}') && !('missing' in r.data))).toBe(true);
  });

  it('refuses a refusal that is malformed', () => {
    const r = webdirectivesSsrSuite.refusals![0];
    const suite = (refusals: unknown) => ({ ...webdirectivesSsrSuite, refusals }) as typeof webdirectivesSsrSuite;
    expect(() => assertSsrWireSuite(suite([r]))).not.toThrow();
    for (const [why, bad] of [
      ['another error', { ...r, expectedError: 'Error' }],
      ['an output', { ...r, expectedHtml: '<b></b>' }],
      ['no expression', { ...r, input: '<template is="if" condition="show"><b>a</b></template>' }],
      ['no template', { ...r, input: '<b>{{x}}</b>' }],
      ['no data', { ...r, data: undefined }],
      ['no id', { ...r, id: '' }],
      ['no description', { ...r, description: '' }],
      ['nothing', null],
      ['the id of a vector', { ...r, id: webdirectivesSsrSuite.vectors[0].id }],
    ] as const) expect(() => assertSsrWireSuite(suite([bad])), why).toThrow(SsrWireSchemaError);
    for (const list of [{}, []]) expect(() => assertSsrWireSuite(suite(list))).toThrow(SsrWireSchemaError);
  });

  it('empty `control:for-each` open marker carries `count="0"` and no `key-hash` token', () => {
    const feEmpty = webdirectivesSsrSuite.vectors.find(
      (v) => v.id === 'webdirectives-ssr/for-each/empty-list-markers-only',
    );
    expect(feEmpty).toBeDefined();
    expect(feEmpty!.expectedHtml).toContain('count="0"');
    expect(feEmpty!.expectedHtml).not.toMatch(/key-hash=/);
  });

  it('`djb2KeyHash` is deterministic and collision-differentiated for distinct key sequences', () => {
    expect(djb2KeyHash('1,2')).toBe('0b866f0a');
    expect(djb2KeyHash('A1,B2,C3')).toBe('d792ea35');
    expect(djb2KeyHash('1,2')).not.toBe(djb2KeyHash('2,1')); // order-sensitive
  });

  it('the validator rejects a `control:for-each` open marker missing the `count` state token (#2065)', () => {
    const bad = {
      standard: 'webdirectives' as const,
      contract: '@webeverything/contracts/webdirectives',
      vectors: [
        {
          id: 'webdirectives-ssr/bad/missing-count',
          description: 'for-each without count token',
          input: '<template is="for-each" items="xs" key="id"><div>{{name}}</div></template>',
          data: {},
          expectedHtml: '<!-- control:for-each items="xs" key="id" -->\n<!-- /control:for-each -->',
        },
      ],
    };
    expect(() => assertSsrWireSuite(bad)).toThrow(SsrWireSchemaError);
  });

  it('the validator rejects a non-empty `control:for-each` open marker missing `key-hash` (#2065)', () => {
    const bad = {
      standard: 'webdirectives' as const,
      contract: '@webeverything/contracts/webdirectives',
      vectors: [
        {
          id: 'webdirectives-ssr/bad/missing-key-hash',
          description: 'non-empty for-each without key-hash',
          input: '<template is="for-each" items="xs" key="id"><div>{{name}}</div></template>',
          data: {},
          expectedHtml:
            '<!-- control:for-each items="xs" key="id" count="1" -->\n' +
            '<div data-key="a">foo</div>\n' +
            '<!-- /control:for-each -->',
        },
      ],
    };
    expect(() => assertSsrWireSuite(bad)).toThrow(SsrWireSchemaError);
  });

  it('the validator rejects a marker with wrong space-padding (byte-exactness is enforced)', () => {
    const bad = {
      standard: 'webdirectives' as const,
      contract: '@webeverything/contracts/webdirectives',
      vectors: [
        {
          id: 'webdirectives-ssr/bad/padding',
          description: 'no space padding',
          input: '<template is="if" condition="x"><b>y</b></template>',
          data: {},
          // Missing the normative inner spaces.
          expectedHtml: '<!--control:if condition="x"-->\n<b>y</b>\n<!--/control:if-->',
        },
      ],
    };
    expect(() => assertSsrWireSuite(bad)).toThrow(SsrWireSchemaError);
  });

  it('the validator rejects a `--` breakout sequence inside a comment marker (injection guard)', () => {
    const bad = {
      standard: 'webdirectives' as const,
      contract: '@webeverything/contracts/webdirectives',
      vectors: [
        {
          id: 'webdirectives-ssr/bad/breakout',
          description: 'raw data with -- in comment',
          input: '<template is="if" condition="x"><b>y</b></template>',
          data: {},
          expectedHtml: '<!-- control:if note="a--b" -->\n<b>y</b>\n<!-- /control:if -->',
        },
      ],
    };
    expect(() => assertSsrWireSuite(bad)).toThrow(SsrWireSchemaError);
  });

  it('the validator rejects `input` that is already-expanded output rather than authoring source', () => {
    const bad = {
      standard: 'webdirectives' as const,
      contract: '@webeverything/contracts/webdirectives',
      vectors: [
        {
          id: 'webdirectives-ssr/bad/output-as-input',
          description: 'input is expanded output',
          input: '<!-- control:if condition="x" -->\n<b>y</b>\n<!-- /control:if -->',
          data: {},
          expectedHtml: '<!-- control:if condition="x" -->\n<b>y</b>\n<!-- /control:if -->',
        },
      ],
    };
    expect(() => assertSsrWireSuite(bad)).toThrow(SsrWireSchemaError);
  });
});
