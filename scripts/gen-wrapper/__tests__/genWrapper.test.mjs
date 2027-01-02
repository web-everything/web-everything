import { spawnSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, it, expect, vi } from 'vitest';
import { transformSync } from 'esbuild';
import ts from 'typescript';
import {
  generateWrapper as generate,
  assertWrapperSource,
  customElementDeclarations,
  wrapperExtension,
  TARGETS,
} from '../genWrapper.mjs';

/** The statements of a wrapper as esbuild reads it, without its import: `$text` and `$waits` where they are needed, the component and its export. */
const statementsOf = (source, target) => {
  const { code } = transformSync(source, { loader: wrapperExtension(target) });
  return ts.createSourceFile('wrapper.js', code, ts.ScriptTarget.Latest).statements.filter((statement) => !ts.isImportDeclaration(statement)).length;
};
/** Each wrapper that a test makes is read by esbuild too, and holds as many statements as were meant. */
const generateWrapper = (declaration, target) => {
  const source = generate(declaration, target);
  expect(statementsOf(source, target)).toBe((target === 'react' ? 2 : 1) + (source.includes('const $text = ') ? 1 : 0)
    + (source.includes('const $waits = ') ? 2 : 0)); // and what hears of the element's definition
  return source;
};

/**
 * A realistic CEM `custom-element` declaration fixture (schema 2.1.0). Current WE
 * blocks.json carries no tagName/attributes/properties (see #822), so we fixture the
 * shape the generator is contracted against — exactly what Lit-Labs/Stencil tools consume.
 */
const fixture = {
  kind: 'class',
  name: 'ComboBox',
  customElement: true,
  tagName: 'fui-combo-box',
  attributes: [
    { name: 'label', fieldName: 'label', type: { text: 'string' } },
    { name: 'placeholder', type: { text: 'string' } },
  ],
  members: [
    { kind: 'field', name: 'open', type: { text: 'boolean' } },
    { kind: 'field', name: 'value', type: { text: 'string' } },
    { kind: 'field', name: 'secret', privacy: 'private', type: { text: 'string' } },
    { kind: 'method', name: 'reset' },
  ],
  events: [
    { name: 'change', type: { text: 'CustomEvent' } },
    { name: 'value-input', type: { text: 'CustomEvent' } },
  ],
  slots: [{ name: '' }],
};

describe('generateWrapper — React', () => {
  const src = generateWrapper(fixture, 'react');

  it('references the custom-element tag', () => {
    expect(src).toContain('React.createElement("fui-combo-box"');
  });

  it('forwards attributes as element bindings and typed props', () => {
    expect(src).toContain('label?: string;');
    expect(src).toContain('placeholder?: string;');
  });

  it('sets reactive properties on the instance (not as attributes)', () => {
    expect(src).toContain('["open", open],');
    expect(src).toContain('["value", value],');
  });

  it('omits private and method members from the property surface', () => {
    expect(src).not.toContain('secret');
    expect(src).not.toContain('.reset = reset');
  });

  it('wires events to React-style handler props (kebab → onPascal)', () => {
    expect(src).toContain('onChange?:');
    expect(src).toContain('onValueInput?:');
    expect(src).toContain('$el.addEventListener("change", h)');
    expect(src).toContain('$el.addEventListener("value-input", h)');
  });

  it('passes children through to the default slot', () => {
    expect(src).toContain('children?: React.ReactNode;');
    expect(src).toContain(', children)');
  });
});

describe('generateWrapper — Vue', () => {
  const src = generateWrapper(fixture, 'vue');

  it('renders the custom-element tag via h()', () => {
    expect(src).toContain('return h(\n        "fui-combo-box"');
  });

  it('declares typed props for attributes and properties', () => {
    expect(src).toContain('label: { type: String, required: false }');
    expect(src).toContain('open: { type: Boolean, required: false, default: undefined }');
  });

  it('assigns properties through vnode hooks without Vue DOM coercion', () => {
    expect(src).toContain('["open", props.open],');
    expect(src).toContain('["value", props.value],');
    expect(src).toContain('$element[name] = $to;');
    expect(src).toContain('onVnodeBeforeMount: $setProperties,');
    expect(src).toContain('onVnodeUpdated: $setProperties,');
  });

  it('declares and re-emits events', () => {
    expect(src).toContain('emits: ["change", "value-input"]');
    expect(src).toContain('emit("change", event)');
    expect(src).toContain('emit("value-input", event)');
  });

  it('forwards the default slot', () => {
    expect(src).toContain('slots.default ? slots.default()');
  });
});

describe('Vue property updates without DOM coercion', () => {
  /** Execute the generated wrapper, including Vue's null coercion and vnode hooks. */
  const drawInto = (declaration, element) => {
    const source = generateWrapper(declaration, 'vue');
    const { code } = transformSync(source.replace(/^import .*$/gm, ''), { loader: 'ts', format: 'cjs' });
    const module = { exports: {} };
    new Function('module', 'defineComponent', 'h', code)(module, (options) => options, (_tag, bindings) => bindings);
    const props = {};
    const render = module.exports.default.setup(props, { slots: {}, emit: () => {} });
    let previous = {};
    let mounted = false;
    return (next) => {
      Object.keys(props).forEach((key) => delete props[key]);
      Object.assign(props, next);
      const bindings = render();
      if (mounted) bindings.onVnodeUpdated?.({ el: element });
      for (const key of new Set([...Object.keys(previous), ...Object.keys(bindings)])) {
        if (!key.startsWith('.') || Object.is(previous[key], bindings[key])) continue;
        const name = key.slice(1);
        let value = bindings[key];
        // Vue 3.5.27 runtime-dom/modules/props.ts: nullish values are converted
        // according to the current property's type, even for a forced .prop.
        if (value == null) {
          const type = typeof element[name];
          if (type === 'boolean') value = false;
          else if (type === 'string') value = '';
          else if (type === 'number') value = 0;
        }
        element[name] = value;
      }
      if (!mounted) bindings.onVnodeBeforeMount?.({ el: element });
      mounted = true;
      previous = bindings;
      return bindings;
    };
  };
  const manifest = JSON.parse(readFileSync(join(dirname(fileURLToPath(import.meta.url)), '../../../custom-elements.json'), 'utf8'));
  const button = customElementDeclarations(manifest).find(({ declaration }) => declaration.tagName === 'we-button').declaration;

  it.each([true, false, null])('ends a switch with null after %s and can start it again', (initial) => {
    let pressed = null;
    const writes = [];
    const element = document.createElement('div');
    Object.defineProperty(element, 'pressed', {
      get: () => pressed,
      set: (value) => {
        writes.push(value);
        pressed = value;
        if (value == null) element.removeAttribute('aria-pressed');
        else element.setAttribute('aria-pressed', String(value));
      },
    });
    const draw = drawInto(button, element);
    draw({ label: 'Mute' });
    expect(writes).toEqual([]);
    draw({ label: 'Mute', pressed: initial });
    if (initial !== null) draw({ label: 'Mute', pressed: null });
    expect(element.pressed).toBe(null);
    expect(element.hasAttribute('aria-pressed')).toBe(false);
    draw({ label: 'Mute', pressed: true });
    expect(element.getAttribute('aria-pressed')).toBe('true');
    const expected = initial === null ? [null, true] : [initial, null, true];
    expect(writes).toEqual(expected);
    // An unrelated render must not overwrite state changed by the element itself.
    element.pressed = false;
    draw({ label: 'Muted', pressed: true });
    expect(element.pressed).toBe(false);
    draw({ label: 'Mute', pressed: undefined });
    // Left out again: back to what the element had before anything was given, and only once.
    expect(writes).toEqual([...expected, false, null]);
    draw({ label: 'Mute again', pressed: undefined });
    expect(writes).toEqual([...expected, false, null]);
    // Giving the prop again resumes ownership, even if its value is unchanged.
    const bindings = draw({ label: 'Mute', pressed: true });
    expect(element.pressed).toBe(true);
    expect(() => bindings.onVnodeBeforeMount({ el: null })).not.toThrow();
    const replacement = { pressed: null };
    bindings.onVnodeBeforeMount({ el: replacement });
    expect(replacement.pressed).toBe(true);
  });

  it.each([['string | null', 'given'], ['number | null', 7], ['boolean | string | null', false]])(
    'preserves explicit null for other property types: %s', (type, initial) => {
      const declaration = { ...button, attributes: [], members: [{ kind: 'field', name: 'value', type: { text: type } }] };
      const element = { value: initial };
      const draw = drawInto(declaration, element);
      draw({ value: initial });
      draw({ value: null });
      expect(element.value).toBe(null);
      draw({ value: initial });
      expect(element.value).toBe(initial);
    },
  );
});

describe('null in the types of a Vue wrapper', () => {
  const propsOf = (text, list) => generateWrapper({
    kind: 'class', customElement: true, name: 'Lamp', tagName: 'x-lamp', events: [],
    attributes: list === 'attributes' ? [{ name: 'state', type: { text } }] : [],
    members: list === 'members' ? [{ kind: 'field', name: 'state', type: { text } }] : [],
  }, 'vue');

  it.each([['boolean | null', 'Boolean'], ['string | null', 'String'], ['"on" | "off" | null', 'String'], ['number | string | null', '[String, Number]']])('a page may give null where the type is %s', (text, ctor) => {
    for (const list of ['attributes', 'members']) {
      expect(propsOf(text, list)).toContain(`state: { type: ${ctor} as unknown as PropType<${text}>, required: false`);
      expect(propsOf(text, list)).toContain("import { defineComponent, h, type PropType } from 'vue';");
    }
  });

  it.each(['boolean', 'string', 'number | undefined', 'Row | null'])('nothing is added where the type is %s', (text) => {
    expect(propsOf(text, 'members')).not.toContain('PropType');
  });
});

describe('Vue properties that are left out, and Vue\'s own hooks', () => {
  const vueOf = (members, events = []) => {
    const source = generateWrapper({ kind: 'class', customElement: true, name: 'Lamp', tagName: 'x-lamp', attributes: [], members, events }, 'vue');
    const { code } = transformSync(source.replace(/^import .*$/gm, ''), { loader: 'ts', format: 'cjs' });
    const module = { exports: {} };
    new Function('module', 'defineComponent', 'h', code)(module, (options) => options, (_tag, bindings) => bindings);
    return module.exports.default;
  };
  const field = (name, text) => ({ kind: 'field', name, type: { text } });

  it('a property that is left out gets back what each element had before', () => {
    const props = { enabled: true, size: 9 };
    const render = vueOf([field('enabled', 'boolean'), field('size', 'number')]).setup(props, { slots: {}, emit: () => {} });
    const element = { enabled: false, size: 3 };
    render().onVnodeBeforeMount({ el: element });
    expect(element).toEqual({ enabled: true, size: 9 });
    props.enabled = undefined;
    render().onVnodeUpdated({ el: element });
    expect(element).toEqual({ enabled: false, size: 9 });
    // Another element of the same component keeps its own first values.
    const other = { enabled: true, size: 5 };
    render().onVnodeBeforeMount({ el: other });
    props.size = undefined;
    render().onVnodeUpdated({ el: other });
    expect(other).toEqual({ enabled: true, size: 5 });
  });

  it('what is left out goes back before anything is given, so it cannot replace that', () => {
    // Two names for one state, as in a number field: writing one changes the other.
    let text = '';
    const element = {
      get value() { return text; }, set value(next) { text = next; },
      get valueAsNumber() { return text === '' ? NaN : Number(text); }, set valueAsNumber(next) { text = Number.isNaN(next) ? '' : String(next); },
    };
    const props = { valueAsNumber: 5 };
    const render = vueOf([field('value', 'string'), field('valueAsNumber', 'number')]).setup(props, { slots: {}, emit: () => {} });
    render().onVnodeBeforeMount({ el: element });
    expect(text).toBe('5');
    delete props.valueAsNumber;
    props.value = '7';
    render().onVnodeUpdated({ el: element });
    expect(text).toBe('7');
    // The first values were read before anything was set: the empty text, not '5'.
    delete props.value;
    render().onVnodeUpdated({ el: element });
    expect(text).toBe('');
  });

  it.each([
    [['value', 'valueAsNumber'], false],
    [['valueAsNumber', 'value'], false],
    [['value', 'valueAsNumber'], true],
    [['valueAsNumber', 'value'], true],
  ])('reapplies an unchanged supplied property after restoration: %j, restoration throws: %s', (names, fails) => {
    let text = '';
    let rejectRestore = fails;
    const element = {
      get value() { return text; }, set value(next) { text = next; },
      get valueAsNumber() { return text === '' ? NaN : Number(text); },
      set valueAsNumber(next) {
        text = Number.isNaN(next) ? '' : String(next);
        if (Number.isNaN(next) && rejectRestore) throw new Error('restore failed after write');
      },
    };
    const props = { value: '7', valueAsNumber: 7 };
    const render = vueOf(names.map((name) => field(name, name === 'value' ? 'string' : 'number')))
      .setup(props, { slots: {}, emit: () => {} });
    render().onVnodeBeforeMount({ el: element });
    expect(text).toBe('7');
    delete props.valueAsNumber;
    const update = () => render().onVnodeUpdated({ el: element });
    if (fails) expect(update).toThrow('restore failed after write');
    else expect(update).not.toThrow();
    expect(text).toBe('7');
    rejectRestore = false;
    update(); // A failed restoration is retried, then the supplied value must still win.
    expect(text).toBe('7');
    element.value = '8';
    update(); // Once restoration is complete, unrelated renders preserve element-owned changes.
    expect(text).toBe('8');
  });

  it('an update writes a property after the attributes it depends on', () => {
    let limit = 5;
    let stored;
    const element = { get value() { return stored; }, set value(next) { stored = next === undefined ? next : Math.min(next, limit); } };
    const props = { value: 3 };
    const render = vueOf([field('value', 'number')]).setup(props, { slots: {}, emit: () => {} });
    render().onVnodeBeforeMount({ el: element });
    expect(stored).toBe(3);
    props.value = 8;
    // As Vue does it: the hook before the update, the attributes, the hook after it.
    const next = render();
    next.onVnodeBeforeUpdate?.({ el: element });
    limit = 10;
    next.onVnodeUpdated({ el: element });
    expect(stored).toBe(8);
  });

  it('a property that cannot be read yet is still set, and cleared when it is left out', () => {
    let size;
    const element = { get size() { if (size === undefined) throw new Error('not initialized'); return size; }, set size(next) { size = next; } };
    const props = { size: 2 };
    const render = vueOf([field('size', 'number')]).setup(props, { slots: {}, emit: () => {} });
    render().onVnodeBeforeMount({ el: element });
    expect(size).toBe(2);
    delete props.size;
    render().onVnodeUpdated({ el: element });
    expect(size).toBe(undefined);
  });

  it('a way back that fails is not hidden, and is tried again at the next update', () => {
    let size = 3;
    let closed = false;
    const element = { get size() { return size; }, set size(next) { if (closed) throw new Error('closed'); size = next; } };
    const props = { size: 9, label: 'one' };
    const render = vueOf([field('size', 'number'), field('label', 'string')]).setup(props, { slots: {}, emit: () => {} });
    render().onVnodeBeforeMount({ el: element });
    delete props.size;
    props.label = 'two';
    closed = true;
    expect(() => render().onVnodeUpdated({ el: element })).toThrow('closed');
    // What is given is written all the same.
    expect(element.label).toBe('two');
    closed = false;
    render().onVnodeUpdated({ el: element });
    expect(size).toBe(3);
  });

  describe('brings back two properties that limit each other when both are left out in one update', () => {
    // The setters keep the value between the two limits, as a range field does.
    const range = () => ({
      kept: 80, limits: [70, 100], writes: 0,
      set(place, limit) { this.limits[place] = limit; this.value = this.kept; },
      get min() { return this.limits[0]; }, set min(limit) { this.set(0, limit); },
      get max() { return this.limits[1]; }, set max(limit) { this.set(1, limit); },
      get value() { return this.kept; }, set value(next) { this.writes += 1; this.kept = Math.max(this.limits[0], Math.min(this.limits[1], next)); },
    });
    const drawn = (names, element, first) => {
      const props = { ...first };
      const render = vueOf(names.map((name) => field(name, 'number'))).setup(props, { slots: {}, emit: () => {} });
      render().onVnodeBeforeMount({ el: element });
      return (next) => {
        for (const name of names) delete props[name];
        Object.assign(props, next);
        render().onVnodeUpdated({ el: element });
      };
    };

    it.each([
      [['value', 'max'], { value: 20, max: 30 }], [['max', 'value'], { value: 20, max: 30 }],
      [['value', 'min'], { value: 95, min: 90 }], [['min', 'value'], { value: 95, min: 90 }],
    ])('members %j, given %j', (names, first) => {
      const element = range();
      const update = drawn(names, element, first);
      expect(element.value).not.toBe(80);
      update({});
      expect([element.min, element.value, element.max]).toEqual([70, 80, 100]);
      element.value = 85;
      update({}); // the way back is over: what the element does by itself stays
      expect(element.value).toBe(85);
    });

    it.each([[['value', 'max', 'min']], [['max', 'min', 'value']]])('what is still given wins: members %j', (names) => {
      const element = range();
      const update = drawn(names, element, { value: 20, max: 30, min: 10 });
      expect(element.value).not.toBe(80);
      update({ min: 90 });
      expect([element.min, element.value, element.max]).toEqual([90, 90, 100]);
    });

    it('writes at most twice what never reads as at first', () => {
      let writes = 0;
      const element = { get size() { return writes; }, set size(_next) { writes += 1; } };
      const update = drawn(['size'], element, { size: 9 });
      expect(writes).toBe(1);
      update({});
      expect(writes).toBe(3);
      update({});
      expect(writes).toBe(3);
    });

    it('writes once what reads as at first, also when that is no number', () => {
      let size = NaN;
      let writes = 0;
      const element = { get size() { return size; }, set size(next) { writes += 1; size = next; } };
      const update = drawn(['size'], element, { size: 9 });
      update({});
      expect([size, writes]).toEqual([NaN, 2]);
    });

    it('a second write that fails is told, and tried again at the next update', () => {
      const element = range();
      const update = drawn(['value', 'max'], element, { value: 20, max: 30 });
      const { set } = Object.getOwnPropertyDescriptor(element, 'value');
      const fails = [false, true]; // the two writes of 80 in the first update; after them all work
      Object.defineProperty(element, 'value', { configurable: true, get() { return element.kept; }, set(next) {
        if (next === 80 && fails.shift()) throw new Error('closed');
        set.call(element, next);
      } });
      expect(() => update({})).toThrow('closed');
      expect(element.kept).toBe(70); // its first write was cut by the limit, its second one failed
      update({});
      expect([element.kept, element.max]).toEqual([80, 100]);
    });
  });

  it.each(['vnode-mounted', 'vnode-before-update', 'vnode-unmounted', 'vnode-anything'])('refuses an event that Vue takes for a hook of its own: %s', (name) => {
    expect(() => vueOf([field('enabled', 'boolean')], [{ name }])).toThrow('has an event that Vue takes for a hook of its own');
    expect(() => vueOf([], [{ name }])).toThrow('has an event that Vue takes for a hook of its own');
  });

  it('an event with a name that only looks alike is passed on', () => {
    expect(() => vueOf([field('enabled', 'boolean')], [{ name: 'v-node-mounted' }, { name: 'node-mounted' }])).not.toThrow();
  });

  it('refuses an event that would take the place of the hook before the mount', () => {
    expect(() => vueOf([field('enabled', 'boolean')], [{ name: 'vnode-before-mount' }])).toThrow('two names that become one, "onVnodeBeforeMount"');
  });

  it('refuses an event that would take the place of the hook before an update', () => {
    expect(() => vueOf([field('enabled', 'boolean')], [{ name: 'vnode-updated' }])).toThrow('two names that become one, "onVnodeUpdated"');
  });

  /** Mounts `element` with what is given; each call after that is an update with what is given then. */
  const mounted = (names, element, first) => {
    const props = { ...first };
    const render = vueOf(names.map((name) => field(name, 'number'))).setup(props, { slots: {}, emit: () => {} });
    render().onVnodeBeforeMount({ el: element });
    return (next) => {
      for (const name of names) delete props[name];
      Object.assign(props, next);
      render().onVnodeUpdated({ el: element });
    };
  };

  it.each([[['value', 'size']], [['size', 'value']]])('leaving out one property keeps what has changed in another on the element: %j', (names) => {
    const element = { value: 0, size: 1 };
    const update = mounted(names, element, { value: 5, size: 2 });
    element.value = 9; // as a person does
    update({ value: 5 });
    expect(element).toEqual({ value: 9, size: 1 });
    update({ value: 6 });
    expect(element).toEqual({ value: 6, size: 1 });
  });

  it('a property whose setter refuses a value does not stop the others, and is thrown at the end of every draw', () => {
    const errors = [];
    vi.stubGlobal('reportError', (error) => errors.push(error.message));
    try {
      let size = 1;
      const element = { other: 0, get size() { return size; }, set size(next) { if (next > 9) throw new RangeError(`at most 9: ${next}`); size = next; }, last: 0 };
      const names = ['other', 'size', 'last'];
      const update = mounted(names, element, { other: 1, size: 2, last: 3 });
      expect(() => update({ other: 4, size: 10, last: 5 })).toThrow('at most 9: 10');
      expect([element.other, element.size, element.last]).toEqual([4, 2, 5]);
      expect(() => update({ other: 6, size: 10, last: 7 })).toThrow('at most 9: 10');
      expect([element.other, element.last]).toEqual([6, 7]);
      update({ other: 6, last: 7 }); // left out: back to what it had at first
      expect([element.size, errors]).toEqual([1, []]); // thrown, so not reported as well
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('of several failures the first is thrown, a way back before a given value, and the others are reported', () => {
    const errors = [];
    vi.stubGlobal('reportError', (error) => errors.push(error.message));
    try {
      let closed = false;
      const refusing = (name, kept = 0) => ({ get: () => kept, set: (next) => { if (closed) throw new Error(`${name} closed`); kept = next; } });
      const element = Object.defineProperties({ last: 0 }, { a: refusing('a'), b: refusing('b'), c: refusing('c') });
      const update = mounted(['a', 'b', 'c', 'last'], element, { a: 1, b: 1, c: 1, last: 1 });
      closed = true;
      expect(() => update({ a: 2, b: 2, last: 2 })).toThrow('c closed');
      expect([element.last, errors]).toEqual([2, ['a closed', 'b closed']]);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('a property whose first write fails is taken back when it is left out', () => {
    let size = 1;
    const element = { get size() { return size; }, set size(next) { size = next; if (next > 9) throw new RangeError('too big'); } };
    const props = { size: 10 };
    const render = vueOf([field('size', 'number')]).setup(props, { slots: {}, emit: () => {} });
    expect(() => render().onVnodeBeforeMount({ el: element })).toThrow('too big');
    delete props.size;
    render().onVnodeUpdated({ el: element });
    expect(size).toBe(1);
  });

  it('a given property that another given one overwrites is written again when a third is left out', () => {
    // Setting a also sets b, as one field of a date does with another.
    const element = { kept: 0, b: 0, c: 0, get a() { return this.kept; }, set a(next) { this.kept = next; this.b = -1; } };
    const update = mounted(['a', 'b', 'c'], element, { a: 1, b: 5, c: 3 });
    expect(element.b).toBe(5);
    update({ a: 2, b: 5 });
    expect([element.a, element.b, element.c]).toEqual([2, 5, 0]);
  });

  describe('a way back that another given property holds back waits', () => {
    const range = () => ({
      at: { min: 0, max: 100, value: 50 },
      put(key, next) { this.at[key] = next; this.at.value = Math.max(this.at.min, Math.min(this.at.max, this.at.value)); },
      get min() { return this.at.min; }, set min(next) { this.put('min', next); },
      get max() { return this.at.max; }, set max(next) { this.put('max', next); },
      get value() { return this.at.value; }, set value(next) { this.put('value', next); },
    });
    const orders = [[['min', 'max', 'value']], [['value', 'max', 'min']]];

    it.each(orders)('until that one is left out: %j', (names) => {
      const element = range();
      const update = mounted(names, element, { min: 60, value: 70 });
      update({ min: 60 });
      expect(element.value).toBe(60);
      update({});
      expect([element.min, element.value]).toEqual([0, 50]);
    });

    it.each(orders)('also when a new limit has moved it meanwhile: %j', (names) => {
      const element = range();
      const update = mounted(names, element, { max: 30, value: 20 });
      update({ max: 30 });
      update({ max: 10 });
      expect(element.value).toBe(10);
      update({});
      expect([element.max, element.value]).toEqual([100, 50]);
    });

    it.each(orders)('unless somebody else has changed it since: %j', (names) => {
      const element = range();
      const update = mounted(names, element, { min: 60, value: 70 });
      update({ min: 60 });
      element.value = 90;
      update({ min: 60 });
      element.value = 60; // the same value again is still somebody else's
      update({});
      expect([element.min, element.value]).toEqual([0, 60]);
    });

    it.each(orders)('and is written as soon as it is given again: %j', (names) => {
      const element = range();
      const update = mounted(names, element, { min: 60, value: 70 });
      update({ min: 60 });
      update({ min: 60, value: 80 });
      update({ min: 60, value: 80, max: 90 });
      update({ value: 80 });
      expect([element.min, element.value]).toEqual([0, 80]);
    });
  });

  describe('a way back gives every other given property its value again', () => {
    // The value is kept between the limits, and a setter given undefined takes its first value.
    const range = () => {
      const at = { min: 0, max: 100, value: 50 };
      const put = (key, next) => { at[key] = next ?? { min: 0, max: 100, value: 50 }[key]; at.value = Math.max(at.min, Math.min(at.max, at.value)); };
      return Object.defineProperties({}, Object.fromEntries(Object.keys(at).map((key) => [key, { configurable: true, get: () => at[key], set: (next) => put(key, next) }])));
    };

    it.each([[['min', 'value']], [['value', 'min']]])('also one that the limit had cut when it was given: %j', (names) => {
      const element = range();
      const update = mounted(names, element, { min: 60, value: 50 });
      expect(element.value).toBe(60);
      update({ value: 50 });
      expect([element.min, element.value]).toEqual([0, 50]);
    });

    it.each([[['min', 'value', 'max']], [['max', 'value', 'min']]])('also when one of them is defined after the mount: %j', (names) => {
      const whole = range();
      const { min, ...others } = Object.getOwnPropertyDescriptors(whole);
      const prototype = Object.defineProperties({}, others);
      const element = Object.create(prototype);
      const update = mounted(names, element, { min: 60, value: 20 });
      expect(element.value).toBe(20);
      const kept = element.min;
      delete element.min;
      Object.defineProperty(prototype, 'min', min);
      element.min = kept;
      expect(element.value).toBe(60);
      update({ value: 20 });
      expect([element.min, element.value]).toEqual([0, 20]);
    });

    it('but not one that a person has changed, also some updates ago', () => {
      const element = { value: 0, size: 1, other: 0 };
      const update = mounted(['value', 'size', 'other'], element, { value: 5, size: 2, other: 1 });
      element.value = 9;
      update({ value: 5, size: 2, other: 3 });
      update({ value: 5, size: 2, other: 3 });
      update({ value: 5, other: 3 });
      expect(element).toEqual({ value: 9, size: 1, other: 3 });
    });
  });

  it.each([[['late', 'value']], [['value', 'late']]])('what the clearing of a property defined late has changed goes back too: %j', (names) => {
    const prototype = { value: 0 };
    const element = Object.create(prototype);
    const update = mounted(names, element, { late: 1, value: 5 });
    delete element.late;
    let late = 1;
    Object.defineProperty(prototype, 'late', { get: () => late, set: (next) => { late = next; if (next === undefined) element.value = 99; } });
    update({});
    expect([element.late, element.value]).toEqual([undefined, 0]);
  });

  it.each([[['open', 'closed']], [['closed', 'open']]])('two opposites end as they began when the element is defined between them: %j', (names) => {
    const prototype = {};
    const element = Object.create(prototype);
    const update = mounted(names, element, { open: true });
    delete element.open;
    let open = true;
    Object.defineProperties(prototype, {
      open: { get: () => open, set: (next) => { open = Boolean(next); } },
      closed: { get: () => !open, set: (next) => { open = !next; } },
    });
    update({ open: true, closed: false });
    update({});
    expect([element.open, element.closed]).toEqual([false, true]);
  });

  it('a person’s change also stays beside a property that the element does not know', () => {
    const element = { value: 0, size: 1 };
    const update = mounted(['value', 'size', 'late'], element, { value: 5, size: 2, late: 1 });
    element.value = 9;
    update({ value: 5, late: 1 });
    expect(element).toEqual({ value: 9, size: 1, late: 1 });
  });

  it.each([
    ['an accessor of its own', (element) => { let value = 0; Object.defineProperty(element, 'value', { configurable: true, get: () => value, set: (next) => { value = next; } }); }],
    ['a class field', (element) => { Object.setPrototypeOf(element, {}); element.value = 0; }],
    ['an accessor of its class', (element) => { let value = 0; delete element.value; Object.setPrototypeOf(element, { get value() { return value; }, set value(next) { value = next; } }); }],
  ])('a definition that puts %s in place of a given value gets that value again', (_, define) => {
    const element = { size: 1 };
    const update = mounted(['value', 'size'], element, { value: 5, size: 2 });
    define(element);
    expect(element.value).toBe(0);
    update({ value: 5 });
    expect([element.value, element.size]).toEqual([5, 1]);
  });

  it('a person’s change after the definition stays, once a draw has written something since', () => {
    const element = { size: 1, other: 0 };
    const update = mounted(['value', 'size', 'other'], element, { value: 5, size: 2, other: 1 });
    let value = 5;
    delete element.value;
    Object.setPrototypeOf(element, { get value() { return value; }, set value(next) { value = next; } });
    update({ value: 5, size: 2, other: 2 });
    element.value = 9;
    update({ value: 5, other: 2 });
    expect([element.value, element.size]).toEqual([9, 1]);
  });

  it('a person’s change stays on an element whose definition gave it an accessor of its own, however often it is drawn', () => {
    const element = { size: 1, other: 0 };
    const update = mounted(['value', 'size', 'other'], element, { value: 5, size: 2, other: 1 });
    let { value } = element;
    Object.defineProperty(element, 'value', { configurable: true, get: () => value, set: (next) => { value = next; } });
    update({ value: 5, size: 2, other: 2 });
    element.value = 9;
    update({ value: 5, other: 2 });
    expect([element.value, element.size]).toEqual([9, 1]);
  });

  it.each([['no element registry', undefined], ['a registry that knows the element', { get: () => class {}, whenDefined: () => { throw new Error('asked'); } }]])(
    'the wrapper loads and sets its properties where there is %s', (_, registry) => {
      vi.stubGlobal('customElements', registry);
      try {
        const element = { size: 1 };
        mounted(['value', 'size'], element, { value: 5, size: 2 })({ value: 5 });
        expect([element.value, element.size]).toEqual([5, 1]);
      } finally { vi.unstubAllGlobals(); }
    });

  describe('when the browser tells of the definition', () => {
    let define;
    let defined;
    beforeEach(() => { // the browser gives everybody the same promise
      defined = new Promise((resolve) => { define = async () => { resolve(); await defined; }; });
      vi.stubGlobal('customElements', { get: () => undefined, whenDefined: () => defined });
    });
    afterEach(() => vi.unstubAllGlobals());
    const ways = [
      ['its class', (element, accessor) => { delete element.value; Object.setPrototypeOf(element, Object.defineProperty({}, 'value', accessor)); }],
      ['the element itself', (element, accessor) => Object.defineProperty(element, 'value', accessor)],
    ];
    const upgrade = (way, element, value) => way(element, { configurable: true, get: () => value, set: (next) => { value = next; } });

    it.each(ways)('a person’s change before the next draw stays, with an accessor on %s', async (_, way) => {
      const element = { size: 1 };
      const update = mounted(['value', 'size'], element, { value: 5, size: 2 });
      upgrade(way, element, 5);
      await define();
      element.value = 9;
      update({ value: 5 });
      expect([element.value, element.size]).toEqual([9, 1]);
    });

    it.each(ways)('a given value that the definition has replaced is set again, with an accessor on %s', async (_, way) => {
      const element = { size: 1 };
      const update = mounted(['value', 'size'], element, { value: 5, size: 2 });
      upgrade(way, element, 0);
      await define();
      update({ value: 5 });
      expect([element.value, element.size]).toEqual([5, 1]);
    });

    it.each(ways)('a replaced value is set again once though nothing is left out, and a later change stays, with an accessor on %s', async (_, way) => {
      const element = { size: 1 };
      const update = mounted(['value', 'size'], element, { value: 5, size: 2 });
      upgrade(way, element, 0);
      await define();
      update({ value: 5, size: 2 });
      expect([element.value, element.size]).toEqual([5, 2]);
      element.value = 9;
      update({ value: 5, size: 3 });
      expect([element.value, element.size]).toEqual([9, 3]);
    });

    it.each([[{ value: 5, size: 2 }, 2], [{ value: 5 }, 1]])('a given value that cannot be read until it is set is set again after the definition, then %j', async (next, size) => {
      const element = { size: 1 };
      const update = mounted(['value', 'size'], element, { value: 5, size: 2 });
      const set = vi.fn();
      delete element.value;
      Object.setPrototypeOf(element, {
        get value() { if (!set.mock.calls.length) throw new Error('not set yet'); return set.mock.lastCall[0]; }, set value(to) { set(to); },
      });
      await define();
      update(next);
      expect([set.mock.calls, element.value, element.size]).toEqual([[[5]], 5, size]);
      element.value = 9;
      update({ ...next, size: 3 });
      expect([element.value, element.size]).toEqual([9, 3]);
    });

    it.each(ways)('a person’s change after the definition has replaced a value stays, with an accessor on %s', async (_, way) => {
      const element = { size: 1 };
      const update = mounted(['value', 'size'], element, { value: 5, size: 2 });
      upgrade(way, element, 0);
      await define();
      element.value = 9;
      update({ value: 5, size: 3 });
      expect([element.value, element.size]).toEqual([9, 3]);
    });

    it.each(ways)('what a page sets as soon as it is told stays, also when it asked before the element was there, with an accessor on %s', async (_, way) => {
      const props = { value: 5, size: 2 };
      const render = vueOf([field('value', 'number'), field('size', 'number')]).setup(props, { slots: {}, emit: () => {} });
      const element = { size: 1 };
      const page = customElements.whenDefined('x-lamp').then(() => { element.value = 9; });
      render().onVnodeBeforeMount({ el: element });
      upgrade(way, element, 5);
      await define();
      await page;
      delete props.size;
      render().onVnodeUpdated({ el: element });
      expect([element.value, element.size]).toEqual([9, 1]);
    });

    it.each([['is taken out', false], ['gives way to another', true]])('an element that %s is let go, also when no definition ever comes', (_, another) => {
      const held = new Set();
      vi.stubGlobal('Set', class extends Set { add(one) { if (typeof one === 'function') held.add(one); return super.add(one); } delete(one) { held.delete(one); return super.delete(one); } });
      const props = { value: 5 };
      const render = vueOf([field('value', 'number')]).setup(props, { slots: {}, emit: () => {} });
      render().onVnodeBeforeMount({ el: {} });
      const [first] = held;
      expect(held.size).toBe(1);
      if (another) render().onVnodeUpdated({ el: {} });
      else render().onVnodeUnmounted();
      expect([held.has(first), held.size]).toEqual([false, another ? 1 : 0]);
    });

    /** A definition that takes the given values over into accessors of a class. */
    const takeOver = (element, prototype) => {
      const early = Object.fromEntries(Object.keys(element).filter((name) => name in prototype).map((name) => [name, element[name]]));
      for (const name of Object.keys(early)) delete element[name];
      Object.setPrototypeOf(element, prototype);
      Object.assign(element, early);
    };

    it.each([['a changed given value', { step: 2 }], ['nothing changed', { step: 1 }]])('a getter that gives a copy at each read is not taken for replaced, with %s', async (_, next) => {
      const list = ['a'];
      const element = {};
      const update = mounted(['selection', 'step'], element, { selection: list, step: 1 });
      let kept = [];
      takeOver(element, { get selection() { return [...kept]; }, set selection(to) { kept = [...to]; } });
      await define();
      element.selection = ['b', 'c'];
      update({ selection: list, ...next });
      expect(element.selection).toEqual(['b', 'c']);
    });

    it.each([
      ['is a prop of the wrapper', ['items', 'chosen', 'size', 'step'], { chosen: 1 }],
      ['is none', ['items', 'size', 'step'], {}],
    ])('only what was replaced is written again, so a setter that resets a choice does not run, where the choice %s', async (_, names, more) => {
      const items = ['a', 'b', 'c'];
      const element = {};
      const update = mounted(names, element, { items, ...more, size: 4, step: 1 });
      const writes = [];
      let kept = [];
      let chosen = 0;
      takeOver(element, {
        get items() { return kept; }, set items(to) { writes.push('items'); kept = to; chosen = 0; },
        get chosen() { return chosen; }, set chosen(to) { writes.push('chosen'); chosen = to; },
      });
      element.size = 1;
      await define();
      element.chosen = 2;
      writes.length = 0;
      update({ items, ...more, size: 4, step: 2 });
      expect([element.chosen, element.size, element.step, writes]).toEqual([2, 4, 2, []]);
    });

    it.each([
      ['an array', () => ['a'], (value) => value.push('b')],
      ['a nested object', () => ({ selected: { id: 1 } }), (value) => { value.selected.id = 2; }],
    ])('a supplied value mutated before definition keeps its identity without resetting a later choice: %s', async (_, make, mutate) => {
      const items = make();
      const element = {};
      const update = mounted(['items', 'size', 'step'], element, { items, size: 4, step: 1 });
      mutate(items);
      let kept;
      const setItems = vi.fn((to) => { kept = to; element.chosen = 0; });
      takeOver(element, { get items() { return kept; }, set items(to) { setItems(to); } });
      element.size = 1;
      await define();
      expect(element.items).toBe(items);
      element.chosen = 2;
      setItems.mockClear();
      update({ items, size: 4, step: 2 });
      expect([element.chosen, element.size, element.step]).toEqual([2, 4, 2]);
      expect(element.items).toBe(items);
      expect(setItems).not.toHaveBeenCalled();
    });

    it.each([['the same list', (kept) => kept], ['a fresh list at each read', (kept) => [...kept]]])('a list changed in place before the definition is not replaced, so its setter does not run: %s', async (_, read) => {
      const items = [{ id: 1 }, { id: 2 }];
      const element = {};
      const update = mounted(['items', 'chosen', 'size', 'step'], element, { items, size: 4, step: 1 });
      const writes = [];
      let kept = [];
      let chosen = 0;
      takeOver(element, {
        get items() { return read(kept); }, set items(to) { writes.push('items'); kept = to; chosen = 0; },
        get chosen() { return chosen; }, set chosen(to) { writes.push('chosen'); chosen = to; },
      });
      items[0].id = 5;
      if (_ === 'the same list') items.push({ id: 3 });
      element.size = 1;
      await define();
      element.chosen = 2;
      writes.length = 0;
      update({ items, size: 4, step: 2 });
      expect([element.chosen, element.size, element.step, writes]).toEqual([2, 4, 2, []]);
    });

    it.each([[['items', 'chosen']], [['chosen', 'items']]])('what comes back is the record that stood there, where a setter takes only members of its list, in the order %j', async (names) => {
      const element = {};
      const record = { id: 1, tags: ['new'] };
      const given = [record];
      const update = mounted([...names, 'step'], element, { items: given, chosen: record, step: 1 });
      let items = [];
      let chosen = null;
      delete element.items;
      delete element.chosen;
      Object.setPrototypeOf(element, {
        get items() { return items; }, set items(to) { items = to; chosen = null; },
        get chosen() { return chosen; }, set chosen(to) { chosen = given.includes(to) ? to : null; },
      });
      chosen = record; // the definition keeps the choice and loses the items
      await define();
      update({ items: given, chosen: record, step: 2 });
      expect(element.items).toBe(given);
      expect(element.chosen).toBe(record);
    });

    it.each([[['items', 'chosen']], [['chosen', 'items']]])('another given value that writing a replaced one moves is written again, in the order %j', async (names) => {
      const element = {};
      const update = mounted([...names, 'step'], element, { items: 'abc', chosen: 1, step: 1 });
      let items = '';
      let chosen = 0;
      delete element.items;
      delete element.chosen;
      Object.setPrototypeOf(element, {
        get items() { return items; }, set items(to) { items = to; chosen = 0; }, get chosen() { return chosen; }, set chosen(to) { chosen = to; },
      });
      chosen = 1; // the definition keeps the choice and loses the items
      await define();
      update({ items: 'abc', chosen: 1, step: 2 });
      expect([element.items, element.chosen]).toEqual(['abc', 1]);
    });

    const choiceKey = Symbol('choice');
    const choices = [
      ['a shallow list', [{ id: 1 }], (value) => [...value], (value) => { value[0].id = 0; }],
      ['a shallow object', { selected: { id: 1 } }, (value) => ({ ...value }), (value) => { value.selected.id = 0; }],
      ['a nested list', { selected: [{ id: 1 }] }, (value) => ({ ...value }), (value) => { value.selected[0].id = 0; }],
      ['a nested date', [new Date(1)], (value) => [...value], (value) => { value[0].setTime(0); }],
      ['a symbol key', { [choiceKey]: { id: 1 } }, (value) => ({ ...value }), (value) => { value[choiceKey].id = 0; }],
      ['a sparse list', [, { id: 1 }], (value) => value.slice(), (value) => { value[1].id = 0; }],
      ['a stable object', { selected: { id: 1 } }, (value) => value, (value) => { value.selected.id = 0; }],
    ];
    const copyChoice = (value) => {
      if (value instanceof Date) return new Date(value);
      if (!value || typeof value !== 'object') return value;
      const copy = Array.isArray(value) ? new Array(value.length) : Object.create(Object.getPrototypeOf(value));
      for (const name of Reflect.ownKeys(value)) if (name !== 'length') copy[name] = copyChoice(value[name]);
      return copy;
    };
    it.each(choices.flatMap(([label, chosen, read, reset]) => [['items', 'chosen'], ['chosen', 'items']].flatMap((names) => [false, true].map((draft) => ({ label, chosen, read, reset, names, draft })))))(
      'a getter cannot hide a nested reset of $label while restoring another property, in the order $names, draft: $draft', async ({ label, chosen, read, reset, names, draft }) => {
        const element = {};
        const update = mounted([...names, 'step'], element, { items: 'abc', chosen, step: 1 });
        let items = '';
        let keptChosen = copyChoice(chosen);
        const writes = [];
        delete element.items;
        delete element.chosen;
        Object.setPrototypeOf(element, {
          get items() { return items; }, set items(to) { writes.push('items'); items = to; reset(keptChosen); },
          get chosen() { return read(keptChosen); }, set chosen(to) { writes.push('chosen'); keptChosen = copyChoice(to); },
        });
        await define();
        if (draft) {
          reset(keptChosen); // a person's choice after definition, distinct from the supplied value
          reset = (value) => { for (const name of Reflect.ownKeys(value)) if (name !== 'length') delete value[name]; };
        }
        const expected = copyChoice(keptChosen);
        // A stable getter's separate object counts as replaced at definition, so it is written on its first turn too.
        const expectedWrites = label === 'a stable object' && names[0] === 'chosen' && !draft ? ['chosen', 'items', 'chosen'] : ['items', 'chosen'];
        update({ items: 'abc', chosen, step: 2 });
        expect([element.items, element.chosen, writes]).toEqual(['abc', expected, expectedWrites]);
        update({ items: 'abc', chosen, step: 3 });
        expect([element.chosen, writes]).toEqual([expected, expectedWrites]);
      });

    it.each([[['a', 'b']], [['b', 'a']]])('mutually resetting setters stop within the write budget, in the order %j', async (names) => {
      const element = {};
      const given = { a: 1, b: 2, step: 1 };
      const update = mounted([...names, 'step'], element, given);
      const at = { a: 0, b: 0 };
      let writes = 0;
      const put = (name, other, value) => {
        if (++writes > 50) throw new Error('cyclic setters exceeded the fail-fast limit');
        at[name] = value;
        at[other] = 0;
      };
      delete element.a;
      delete element.b;
      Object.setPrototypeOf(element, {
        get a() { return at.a; }, set a(value) { put('a', 'b', value); },
        get b() { return at.b; }, set b(value) { put('b', 'a', value); },
      });
      await define();
      update({ ...given, step: 2 });
      expect(writes).toBe(8); // one pass plus at most one more for each of the three given properties
    });

    it.each([false, true])('comparison of a parent with 200 linked children bounds property reads, fresh getter: %s', (fresh) => {
      let reads = 0;
      const track = (value) => new Proxy(value, {
        get(target, key, receiver) {
          if (++reads > 100000) throw new Error('linked comparison exceeded the fail-fast limit');
          return Reflect.get(target, key, receiver);
        },
      });
      const parent = track({ children: [] });
      parent.children = Array.from({ length: 200 }, (_, id) => track({ id, parent }));
      let kept = parent;
      let writes = 0;
      const element = {
        get value() { return fresh ? { ...kept } : kept; },
        set value(next) { writes++; kept = next; },
      };
      const update = mounted(['value', 'step'], element, { value: parent, step: 1 });
      reads = 0;
      update({ value: parent, step: 2 });
      expect(reads).toBeLessThan(20000);
      expect(writes).toBe(1);
    });

    it('a shared record is compared against every distinct counterpart', async () => {
      const given = { left: { id: 1 }, right: { id: 2 } };
      const element = {};
      const update = mounted(['value', 'step'], element, { value: given, step: 1 });
      const shared = { id: 1 };
      let kept = { left: shared, right: shared };
      let writes = 0;
      delete element.value;
      Object.setPrototypeOf(element, {
        get value() { return { ...kept }; }, set value(next) { writes++; kept = next; },
      });
      await define();
      update({ value: given, step: 2 });
      expect(kept).toEqual(given);
      expect(writes).toBe(1);
    });

    it('a restored draft snapshot keeps cycles and non-enumerable fields', async () => {
      const element = {};
      const chosen = [{ id: 1 }];
      const update = mounted(['items', 'chosen', 'step'], element, { items: 'abc', chosen, step: 1 });
      let items = '';
      let keptChosen = [{ id: 1 }];
      delete element.items;
      delete element.chosen;
      Object.setPrototypeOf(element, {
        get items() { return items; }, set items(to) { items = to; keptChosen[0].id = 0; },
        get chosen() { return [...keptChosen]; }, set chosen(to) { keptChosen = to; },
      });
      await define();
      keptChosen[0].id = 2;
      keptChosen[0].self = keptChosen[0];
      Object.defineProperty(keptChosen[0], 'hidden', { value: { id: 3 }, enumerable: false });
      update({ items: 'abc', chosen, step: 2 });
      const [restored] = element.chosen;
      expect(restored.id).toBe(2);
      expect(restored.self).toBe(restored);
      expect(Object.getOwnPropertyDescriptor(restored, 'hidden').enumerable).toBe(false);
      expect(restored.hidden).toEqual({ id: 3 });
      expect(chosen).toEqual([{ id: 1 }]);
    });

    it('a draft that writing a replaced list moves comes back as the person’s own, not as what was given', async () => {
      const element = {};
      const update = mounted(['chosen', 'items', 'step'], element, { chosen: 1, items: 'abc', step: 1 });
      let items = '';
      let chosen = 0;
      delete element.items;
      delete element.chosen;
      Object.setPrototypeOf(element, {
        get items() { return items; }, set items(to) { items = to; chosen = 0; }, get chosen() { return chosen; }, set chosen(to) { chosen = to; },
      });
      chosen = 1; // the definition keeps the choice and loses the items
      await define();
      chosen = 2; // as a person does
      update({ chosen: 1, items: 'abc', step: 2 });
      expect([element.items, element.chosen]).toEqual(['abc', 2]);
    });

    it('a list, a country and a province that were replaced come back in order, and stay', async () => {
      const element = {};
      const given = { countries: 'FR,CA', country: 'CA', province: 'ON', step: 1 };
      const update = mounted(Object.keys(given), element, given);
      const at = { countries: '', country: 'CA', province: '' }; // the definition keeps the country
      for (const name of Object.keys(at)) delete element[name];
      Object.setPrototypeOf(element, {
        get countries() { return at.countries; }, set countries(to) { at.countries = to; this.country = to.split(',')[0]; },
        get country() { return at.country; }, set country(to) { at.country = to; at.province = ''; },
        get province() { return at.province; }, set province(to) { at.province = to; },
      });
      await define();
      update({ ...given, step: 2 });
      expect(at).toEqual({ countries: 'FR,CA', country: 'CA', province: 'ON' });
      update({ ...given, step: 3 });
      expect(at).toEqual({ countries: 'FR,CA', country: 'CA', province: 'ON' });
    });

    // Each of three properties resets those under it. Whatever the manifest's order is, whatever the definition has replaced
    // and whatever a person has changed since: each ends as the person left it, and else as it was given.
    const ORDERS = ['abc', 'acb', 'bac', 'bca', 'cab', 'cba'];
    const SUBSETS = ['', 'a', 'b', 'c', 'ab', 'ac', 'bc', 'abc'];
    it.each(ORDERS)('three properties that depend on each other, in the order %s, with each of them replaced, changed, both or neither', async (order) => {
      const given = { a: 'A', b: 'B', c: 'C' };
      const wrong = [];
      for (const lost of SUBSETS) for (const changed of SUBSETS) {
        const element = {};
        const update = mounted([...order], element, given);
        const at = { ...given };
        for (const name of lost) at[name] = 'default';
        for (const name of order) delete element[name];
        Object.setPrototypeOf(element, {
          get a() { return at.a; }, set a(to) { at.a = to; at.b = ''; at.c = ''; },
          get b() { return at.b; }, set b(to) { at.b = to; at.c = ''; },
          get c() { return at.c; }, set c(to) { at.c = to; },
        });
        await define();
        for (const name of changed) at[name] = `person ${name}`;
        update(given);
        const expected = Object.fromEntries(['a', 'b', 'c'].map((name) => [name, changed.includes(name) ? `person ${name}` : given[name]]));        if (JSON.stringify(at) !== JSON.stringify(expected)) wrong.push({ lost, changed, at: { ...at } });
        update(given);
        if (JSON.stringify(at) !== JSON.stringify(expected)) wrong.push({ lost, changed, again: { ...at } });
      }
      expect(wrong).toEqual([]);
    });

    it('a value that reads as given when it can be read again is not written again', async () => {
      const element = {};
      const update = mounted(['value', 'step'], element, { value: 5, step: 1 });
      const written = vi.fn();
      let kept;
      delete element.value;
      Object.setPrototypeOf(element, { get value() { if (kept === undefined) throw new Error('not yet'); return kept; }, set value(to) { written(to); kept = to; } });
      await define();
      kept = 5; // the element has loaded it itself
      update({ value: 5, step: 2 });
      expect(written).not.toHaveBeenCalled();
    });

    it.each([['stays unreadable', undefined], ['shows a default of its own', 0], ['shows what a page set', 9]])('a value that could not be read at the definition is written at the next draw when it then %s', async (_, set) => {
      const element = {};
      const update = mounted(['value', 'step'], element, { value: 5, step: 1 });
      let kept;
      delete element.value;
      Object.setPrototypeOf(element, { get value() { if (kept === undefined) throw new Error('not set yet'); return kept; }, set value(to) { kept = to; } });
      await define();
      kept = set;
      update({ value: 5, step: 2 });
      expect(element.value).toBe(5);
      element.value = 7; // once it is known, a later change stays
      update({ value: 5, step: 3 });
      expect(element.value).toBe(7);
    });

    const picked = Symbol('picked');
    const nested = (levels, last) => levels ? [nested(levels - 1, last)] : last;
    it.each([
      ['a list', ['a'], [], (kept) => [...kept]],
      ['a list of objects', [{ id: 1, tags: ['x'] }], [{ id: 1, tags: [] }], (kept) => structuredClone(kept)],
      ['an object', { from: 1 }, { from: 2 }, (kept) => ({ ...kept })],
      ['a date', new Date(5), new Date(0), (kept) => new Date(kept)],
      ['a map', new Map([['a', 1]]), new Map(), (kept) => new Map(kept)],
      ['a set', new Set(['a']), new Set(), (kept) => new Set(kept)],
      ['a list with gaps', [, , ,], [,], (kept) => { const list = []; list.length = kept.length; return list; }],
      ['an object with a symbol for a name', { [picked]: 1 }, { [picked]: 2 }, (kept) => ({ ...kept })],
      ['an object with one more symbol', { [picked]: 1 }, {}, (kept) => ({ ...kept })],
      ['a list twelve deep', nested(12, 'a'), nested(12, 'b'), (kept) => structuredClone(kept)],
      ['a map in a list', [new Map([['a', 1]])], [new Map()], (kept) => structuredClone(kept)],
    ])('a given value that the definition throws away is written again where the getter gives a copy: %s', async (_, given, own, copy) => {
      const element = {};
      const update = mounted(['selection', 'step'], element, { selection: given, step: 1 });
      let kept = own;
      delete element.selection;
      Object.setPrototypeOf(element, { get selection() { return copy(kept); }, set selection(to) { kept = copy(to); } });
      await define();
      update({ selection: given, step: 2 });
      expect(element.selection).toEqual(given);
    });

    it('a given value that the write of another makes unreadable is written too', async () => {
      const element = {};
      const update = mounted(['items', 'chosen', 'step'], element, { items: 'abc', chosen: 1, step: 1 });
      let items = '';
      let chosen = 1; // the definition keeps the choice and loses the items
      delete element.items;
      delete element.chosen;
      Object.setPrototypeOf(element, {
        get items() { return items; }, set items(to) { items = to; chosen = undefined; },
        get chosen() { if (chosen === undefined) throw new Error('not chosen yet'); return chosen; }, set chosen(to) { chosen = to; },
      });
      await define();
      update({ items: 'abc', chosen: 1, step: 2 });
      expect([element.items, element.chosen]).toEqual(['abc', 1]);
    });

    it.each([
      ['read well at the definition and no longer at the next draw', false],
      ['can be read only once the other one is written', true],
    ])('a given value that the write of another resets is written again, also where it %s', async (_, closed) => {
      const element = {};
      const update = mounted(['chosen', 'items', 'step'], element, { chosen: 1, items: 'abc', step: 1 });
      let [items, chosen, open] = ['', closed ? 0 : 1, !closed];
      delete element.items;
      delete element.chosen;
      Object.setPrototypeOf(element, {
        get items() { return items; }, set items(to) { items = to; chosen = 0; open = true; },
        get chosen() { if (!open) throw new Error('not ready'); return chosen; }, set chosen(to) { chosen = to; },
      });
      await define();
      open = false;
      update({ chosen: 1, items: 'abc', step: 2 });
      expect([element.items, element.chosen]).toEqual(['abc', 1]);
    });

    it('a write that is refused is tried once at each draw, also while others are mended', async () => {
      const element = {};
      const update = mounted(['chosen', 'items', 'size', 'step'], element, { chosen: 1, items: 'abc', size: 4, step: 1 });
      let [items, tries] = ['', 0];
      for (const name of ['items', 'chosen']) delete element[name];
      Object.setPrototypeOf(element, {
        get items() { return items; }, set items(to) { items = to; },
        get chosen() { return 0; }, set chosen(to) { tries += 1; throw new Error('refused'); },
      });
      await define();
      expect(() => update({ chosen: 1, items: 'abc', size: 4, step: 2 })).toThrow('refused');
      expect([element.items, tries]).toEqual(['abc', 1]);
      expect(() => update({ chosen: 1, items: 'abc', size: 4, step: 2 })).toThrow('refused');
      expect([element.items, tries]).toEqual(['abc', 2]);
    });

    it('a registry without whenDefined does not break the import', () => {
      vi.stubGlobal('customElements', { get: () => undefined, define() {} });
      expect(() => vueOf([field('value', 'number')])).not.toThrow();
    });

    it('with a registry without whenDefined, an update after the definition writes what has changed', () => {
      vi.stubGlobal('customElements', { get: () => undefined, define() {} });
      const element = {};
      const update = mounted(['value', 'step'], element, { value: 5, step: 1 });
      let value = 0;
      delete element.value;
      Object.setPrototypeOf(element, { get value() { return value; }, set value(to) { value = to; } });
      update({ value: 6, step: 1 });
      expect(element.value).toBe(6);
    });

    it('a definition that comes when another element stands there changes nothing for that one', async () => {
      const props = { value: 5, size: 2 };
      const render = vueOf([field('value', 'number'), field('size', 'number')]).setup(props, { slots: {}, emit: () => {} });
      const [gone, element] = [{ size: 1 }, { value: 0, size: 1 }];
      render().onVnodeBeforeMount({ el: gone });
      render().onVnodeUpdated({ el: element });
      element.value = 9;
      upgrade(ways[0][1], gone, 0);
      await define();
      delete props.size;
      render().onVnodeUpdated({ el: element });
      expect(element).toEqual({ value: 9, size: 1 });
    });
  });

  it.each([2, 3])('a person’s change after a definition nobody told of stays while nothing is left out, with the size %i', (size) => {
    const element = { size: 1 };
    const update = mounted(['value', 'size'], element, { value: 5, size: 2 });
    let value = 5;
    delete element.value;
    Object.setPrototypeOf(element, { get value() { return value; }, set value(next) { value = next; } });
    element.value = 9;
    update({ value: 5, size });
    expect([element.value, element.size]).toEqual([9, size]);
    update({ value: 6, size });
    expect([element.value, element.size]).toEqual([6, size]);
  });

  it('a given value that a definition nobody told of has replaced is written again when another is left out', () => {
    const element = { size: 1 };
    const update = mounted(['value', 'size'], element, { value: 5, size: 2 });
    let value = 0;
    delete element.value;
    Object.setPrototypeOf(element, { get value() { return value; }, set value(next) { value = next; } });
    update({ value: 5 });
    expect([element.value, element.size]).toEqual([5, 1]);
  });

  it.each([[['open', 'closed', 'size']], [['closed', 'open', 'size']]])('two opposites that went back stay so when another is left out, in the order %j', (names) => {
    let open = true;
    const element = { size: 1 };
    const update = mounted(names, element, { open: true, size: 4 });
    delete element.open;
    Object.setPrototypeOf(element, {
      get open() { return open; }, set open(next) { open = Boolean(next); }, get closed() { return !open; }, set closed(next) { open = !next; },
    });
    update({ open: true, size: 4 });
    update({ open: true, closed: false, size: 4 });
    update({ size: 4 });
    expect(element.open).toBe(false);
    update({});
    expect([element.open, element.size]).toEqual([false, 1]);
  });

  it.each([[['value', 'min', 'size']], [['size', 'min', 'value']], [['min', 'size', 'value']]])('a value looked at late waits for its limit, also when something else went back with it, in the order %j', (names) => {
    const at = { min: 0, value: 50 };
    const element = { size: 1 };
    const update = mounted(names, element, { size: 2 });
    Object.setPrototypeOf(element, {
      get min() { return at.min; }, set min(next) { at.min = next; at.value = Math.max(at.value, next); },
      get value() { return at.value; }, set value(next) { at.value = Math.max(at.min, next); },
    });
    update({ value: 70, min: 60, size: 2 });
    update({ min: 60 });
    expect([element.value, element.size]).toEqual([60, 1]);
    update({});
    expect([element.value, element.min]).toEqual([50, 0]);
  });

  it('an element that takes the place of one defined late goes back as if it had always been there', () => {
    const range = (...names) => {
      const at = { min: 0, max: 100, value: 50 };
      const element = {};
      for (const name of names) Object.defineProperty(element, name, { configurable: true, enumerable: true, get: () => at[name], set: (next) => { at[name] = next; at.value = Math.max(at.min, Math.min(at.max, at.value)); } });
      return element;
    };
    const ends = (before) => {
      const props = {};
      const render = vueOf(['min', 'max'].map((name) => field(name, 'number'))).setup(props, { slots: {}, emit: () => {} });
      const draw = (element, next) => { delete props.min; delete props.max; Object.assign(props, next); render().onVnodeUpdated({ el: element }); };
      if (before) {
        const late = range('min', 'value');
        draw(late, { min: 10 });
        Object.defineProperty(late, 'max', Object.getOwnPropertyDescriptor(range('max'), 'max'));
        draw(late, { min: 11, max: 91 });
      }
      const element = range('min', 'max', 'value');
      draw(element, { min: 60, max: 30 });
      draw(element, {});
      return { ...element };
    };
    expect(ends(true)).toEqual(ends(false));
  });

  it('a person’s change that the way back of another property has overwritten gives way to the given value', () => {
    const element = { value: 0, kept: 1, get size() { return this.kept; }, set size(next) { this.kept = next; this.value = -1; } };
    const update = mounted(['size', 'value'], element, { size: 2, value: 5 });
    element.value = 9;
    update({ value: 5 });
    expect([element.size, element.value]).toEqual([1, 5]);
  });

  it('a value that waits stays as a person has changed it, also when the next draw leaves out its limit', () => {
    const at = { min: 0, value: 50 };
    const put = (key, next) => { at[key] = next; at.value = Math.max(at.min, at.value); };
    const element = { get min() { return at.min; }, set min(next) { put('min', next); }, get value() { return at.value; }, set value(next) { put('value', next); } };
    const update = mounted(['min', 'value'], element, { min: 60, value: 70 });
    update({ min: 60 });
    expect(element.value).toBe(60);
    element.value = 80;
    update({});
    expect([element.min, element.value]).toEqual([0, 80]);
  });

  it('a way back that had to wait and then failed is tried again at the next update', () => {
    let min = 0;
    let value = 50;
    let closed = false;
    const element = {
      get min() { return min; }, set min(next) { min = next; value = Math.max(min, value); },
      get value() { return value; }, set value(next) { if (closed) throw new Error('closed'); value = Math.max(min, next); },
    };
    const update = mounted(['min', 'value'], element, { min: 60, value: 70 });
    update({ min: 60 });
    closed = true;
    expect(() => update({})).toThrow('closed');
    closed = false;
    update({});
    expect([element.min, element.value]).toEqual([0, 50]);
  });

});

describe('flag, don\'t fake', () => {
  it('throws on a non-custom-element (class) declaration — no tag to wrap', () => {
    const classDecl = { kind: 'class', name: 'TypeAheadBehavior' };
    expect(() => generateWrapper(classDecl, 'react')).toThrow(/not a custom-element/);
  });

  it('throws on an unknown target', () => {
    expect(() => generateWrapper(fixture, 'solid')).toThrow(/unknown target/);
  });
});

describe('customElementDeclarations', () => {
  it('extracts only custom-element declarations from a manifest', () => {
    const manifest = {
      modules: [
        { path: 'a.ts', declarations: [fixture] },
        { path: 'b.ts', declarations: [{ kind: 'class', name: 'Plain' }] },
      ],
    };
    const found = customElementDeclarations(manifest);
    expect(found).toHaveLength(1);
    expect(found[0].declaration.tagName).toBe('fui-combo-box');
    expect(found[0].module).toBe('a.ts');
  });

  it('handles an empty/malformed manifest without throwing', () => {
    expect(customElementDeclarations({})).toEqual([]);
    expect(customElementDeclarations(null)).toEqual([]);
  });
});

describe('targets metadata', () => {
  it('exposes the supported targets', () => {
    expect(TARGETS).toEqual(['react', 'vue']);
  });
  it('picks the right extension per target', () => {
    expect(wrapperExtension('react')).toBe('tsx');
    expect(wrapperExtension('vue')).toBe('ts');
  });
});

describe('a property that is left out again (React)', () => {
  /** Runs the generated component with stand-ins for React's hooks; the answer draws it on `element` with the props given. */
  const component = (element, names = ['entries', 'route'], errors = []) => {
    const source = generateWrapper({
      kind: 'class', name: 'ViewSample', customElement: true, tagName: 'view-sample',
      attributes: [], members: names.map((name) => ({ kind: 'field', name, type: { text: 'string[]' } })),
    }, 'react');
    const { code } = transformSync(source.replace(/^import .*$/m, ''), { loader: 'tsx', format: 'cjs' });
    const refs = [];
    let next = 0;
    const useRef = (value) => { refs[next] ??= { current: value }; return refs[next++]; };
    let effect;
    const module = { exports: {} };
    new Function('module', 'React', 'useRef', 'useLayoutEffect', 'reportError', code)(module, { createElement: (_tag, { ref }) => { ref.current = element; } }, useRef, (run) => { effect = run; }, (error) => errors.push(error.message));
    return (props) => { next = 0; module.exports.default(props); effect(); };
  };

  it('gets the value that the element had before the first one', () => {
    const own = ['own'];
    const element = { entries: own };
    const draw = component(element);
    draw({});
    expect(element).toEqual({ entries: own });
    draw({ entries: ['a'], route: ['b'] });
    draw({ entries: ['c'], route: ['d'] });
    expect(element).toEqual({ entries: ['c'], route: ['d'] });
    draw({ entries: undefined });
    expect(element.entries).toBe(own);
    expect('route' in element).toBe(false); // the element had none
    element.entries = ['its own']; // what the element does by itself then stays
    draw({});
    expect(element.entries).toEqual(['its own']);
    draw({ entries: null });
    expect(element.entries).toBe(null);
    draw({});
    expect(element.entries).toBe(own); // always what was there before the wrapper set anything
  });

  it('shows what the element brings along when it is defined only after the first value', () => {
    const element = {};
    const draw = component(element);
    draw({ entries: ['a'] });
    Object.setPrototypeOf(element, { get entries() { return ['own']; } });
    draw({});
    expect(element.entries).toEqual(['own']);
  });

  // Two properties that show one state, in both orders of the manifest.
  it.each([[['value', 'valueAsNumber']], [['valueAsNumber', 'value']]])('never replaces one that is given: %s', (names) => {
    const element = { value: '', get valueAsNumber() { return this.value === '' ? NaN : Number(this.value); }, set valueAsNumber(value) { this.value = Number.isNaN(value) ? '' : String(value); } };
    const draw = component(element, names);
    draw({ valueAsNumber: 5 });
    draw({ value: '7' });
    expect(element.value).toBe('7');
    draw({ valueAsNumber: 8 });
    expect(element.value).toBe('8');
    draw({ value: '9', valueAsNumber: undefined });
    draw({});
    expect(element.value).toBe('');
  });

  it.each([[['open', 'closed']], [['closed', 'open']]])('goes back over several steps to what was there at first: %s', (names) => {
    const element = { open: false, get closed() { return !this.open; }, set closed(value) { this.open = !value; } };
    const draw = component(element, names);
    draw({ open: true });
    draw({ closed: false });
    expect(element.open).toBe(true);
    draw({ open: true, closed: false });
    draw({});
    expect(element.open).toBe(false);
  });

  const door = () => ({ open: false, get closed() { return !this.open; }, set closed(value) { this.open = !value; } });
  const field = (value) => ({ value, get valueAsNumber() { return this.value === '' ? NaN : Number(this.value); }, set valueAsNumber(next) { this.value = Number.isNaN(next) ? '' : String(next); } });
  it.each([[['open', 'closed']], [['closed', 'open']]])('goes back to what was there at first when the times of two overlap: %s', (names) => {
    const steps = [{ open: true }, { closed: false }, { open: true, closed: false }, { open: false }, { closed: true }, { open: false, closed: true }];
    for (const start of [false, true]) for (const a of steps) for (const b of steps) for (const c of steps) {
      const element = Object.assign(door(), { open: start });
      const draw = component(element, names);
      for (const props of [a, b, c]) {
        draw(props);
        expect(element.open, JSON.stringify([start, a, b, c])).toBe(props.open ?? !props.closed);
      }
      draw({});
      expect(element.open, JSON.stringify([start, a, b, c])).toBe(start);
    }
  });

  it.each([[['value', 'valueAsNumber']], [['valueAsNumber', 'value']]])('goes back to a first value that the other property cannot say: %s', (names) => {
    const element = field('abc');
    const draw = component(element, names);
    draw({ value: '1' });
    draw({ value: '2', valueAsNumber: 2 });
    draw({});
    expect(element.value).toBe('abc');
  });

  /** Keeps its value between its limits, as a range input does. */
  const range = () => ({
    limits: [0, 100], kept: 50,
    set(at, limit) { this.limits[at] = limit; this.value = this.kept; },
    get min() { return this.limits[0]; }, set min(value) { this.set(0, value); }, get max() { return this.limits[1]; }, set max(value) { this.set(1, value); },
    get value() { return this.kept; }, set value(value) { this.kept = Math.max(this.limits[0], Math.min(this.limits[1], value)); },
  });
  it.each([[['value', 'min', 'max']], [['min', 'max', 'value']], [['max', 'value', 'min']]])('goes back between the first limits: %s', (names) => {
    for (const steps of [[{ value: 70 }, { value: 70, min: 60 }], [{ min: 60 }, { value: 70, min: 60 }], [{ value: 70, min: 60, max: 80 }], [{ value: 25, min: 20, max: 30 }], [{ value: 25 }, { value: 25, max: 30 }, { value: 25, min: 20, max: 30 }]]) {
      const element = range();
      const draw = component(element, names);
      for (const props of [...steps, {}]) draw(props);
      expect([element.min, element.value, element.max], JSON.stringify(steps)).toEqual([0, 50, 100]);
    }
  });

  // The element takes over what was set before it was defined.
  it.each([[['open', 'closed']], [['closed', 'open']]])('goes back when the element is defined after the first value: %s', (names) => {
    for (const later of [[{ closed: true }], [{ open: true }, { closed: true }], [{ open: true }], [{ open: true }, { open: true, closed: false }]]) {
      const element = {};
      const draw = component(element, names);
      draw({ open: true });
      const { open } = element;
      delete element.open;
      Object.setPrototypeOf(element, { get open() { return !!this.is; }, set open(value) { this.is = value; }, get closed() { return !this.is; }, set closed(value) { this.is = !value; } });
      element.open = open;
      for (const props of [...later, {}]) draw(props);
      expect(element.open, JSON.stringify(later)).toBe(false);
    }
  });

  it('reads nothing as long as nothing is given', () => {
    const draw = component({ get entries() { throw new Error('read'); }, get route() { this.reads = (this.reads ?? 0) + 1; return 1; } });
    draw({});
    draw({});
    const element = { get route() { this.reads = (this.reads ?? 0) + 1; return 1; } };
    component(element)({});
    expect(element.reads).toBe(undefined);
  });

  it('never takes a value that was given for the first one', () => {
    // It cannot be read at first; later it can.
    let ready = false;
    const element = { kept: undefined, get entries() { if (!ready) throw new Error('no content yet'); return this.kept; }, set entries(value) { this.kept = value; } };
    const draw = component(element, ['entries']);
    draw({ entries: ['a'] });
    ready = true;
    draw({});
    draw({ entries: ['b'] });
    draw({});
    expect(element.kept).toEqual(['b']); // the first value is not known, so the last one stays
    // It does not take its first value back.
    const errors = [];
    const strict = { kept: undefined, get entries() { return this.kept; }, set entries(value) { if (!value) throw new Error('no value'); this.kept = value; } };
    const again = component(strict, ['entries'], errors);
    for (const props of [{ entries: ['a'] }, {}, { entries: ['b'] }, {}]) again(props);
    expect(strict.kept).toEqual(['b']);
    expect(errors).toEqual(['no value', 'no value']);
  });

  it('leaves the value where the element is defined between two values and cannot be read', () => {
    const element = {};
    const draw = component(element, ['entries']);
    draw({ entries: ['a'] });
    draw({});
    let held;
    Object.setPrototypeOf(element, { get entries() { throw new Error('no content yet'); }, set entries(value) { held = value; } });
    draw({ entries: ['b'] });
    draw({});
    expect(held).toEqual(['b']);
  });

  it('finds the first value of an element that is defined between two values', () => {
    const element = {};
    const draw = component(element, ['entries']);
    draw({ entries: ['a'] });
    draw({});
    let held = 'own';
    Object.setPrototypeOf(element, { get entries() { return held; }, set entries(value) { held = value; } });
    draw({ entries: ['b'] });
    expect(held).toEqual(['b']);
    draw({});
    expect(held).toBe('own');
  });

  it('writes a value that is given once each time, and nothing else', () => {
    const writes = [];
    const draw = component({ kept: 'own', get entries() { return this.kept; }, set entries(value) { this.kept = value; writes.push(value); } }, ['entries']);
    for (const props of [{}, { entries: 'a' }, { entries: 'b' }, { entries: 'b' }, {}, {}]) draw(props);
    expect(writes).toEqual(['a', 'b', 'b', 'own']);
  });

  it('leaves the value of a property that cannot be read at first', () => {
    const errors = [];
    const element = { get entries() { throw new Error('no content yet'); }, set entries(value) { this.shown = value; } };
    const draw = component(element, ['entries'], errors);
    draw({ entries: ['a'] });
    expect(element.shown).toEqual(['a']);
    draw({});
    expect(element.shown).toEqual(['a']);
    expect(errors).toEqual([]);
  });

  it.each([true, false])('goes on where a property does not take its first value back, and reports it (it can be read: %s)', (readable) => {
    const errors = [];
    const element = Object.defineProperty({ route: 'own' }, 'entries', { ...(readable && { get: () => undefined }), set(value) { this.shown = value.map(String); } });
    const draw = component(element, ['entries', 'route'], errors);
    draw({ entries: [1], route: 'a' });
    draw({ route: 'b' });
    expect(element).toMatchObject({ shown: ['1'], route: 'b' });
    expect(errors).toEqual([expect.stringContaining('undefined')]);
    draw({});
    expect(element.route).toBe('own');
    expect(errors).toHaveLength(1);
  });

  it('reports an error that comes only when a first value is written once more', () => {
    const errors = [];
    let entries = 'own';
    let writes = 0;
    const element = {
      get entries() { return entries; },
      set entries(value) { if (++writes === 3) throw new Error('locked by now'); entries = value; },
      get route() { return this.at ?? 'home'; },
      set route(value) { this.at = value; entries = 'changed'; },
    };
    const draw = component(element, ['route', 'entries'], errors);
    draw({ route: 'a', entries: ['a'] });
    draw({});
    expect(writes).toBe(3);
    expect(errors).toEqual(['locked by now']);
  });

  /** A range as browsers have it: the value stays between the limits. */
  const limited = () => {
    const at = { min: 0, value: 50 };
    return {
      get min() { return at.min; }, set min(next) { at.min = next; at.value = Math.max(at.value, next); },
      get value() { return at.value; }, set value(next) { at.value = Math.max(at.min, next); },
    };
  };

  it.each([[['min', 'value']], [['value', 'min']]])('brings back a first value once the property that held it back is left out too: %s', (names) => {
    const element = limited();
    const draw = component(element, names);
    draw({ min: 60, value: 70 });
    draw({ min: 60 });
    expect(element).toMatchObject({ min: 60, value: 60 });
    draw({ min: 55 });
    draw({});
    expect(element).toMatchObject({ min: 0, value: 50 });
  });

  it('tries again only when another one is left out, and not once the first value is back', () => {
    const element = limited();
    const draw = component(element, ['min', 'value', 'route']);
    draw({ min: 60, value: 70, route: 'a' });
    draw({ min: 60, route: 'a' });
    const writes = vi.spyOn(element, 'value', 'set');
    draw({ min: 60, route: 'b' });
    expect(writes).not.toHaveBeenCalled();
    draw({ route: 'b' });
    expect(element.value).toBe(50);
    element.value = 60;
    draw({});
    expect(element.value).toBe(60);
  });

  it.each([[['min', 'value']], [['value', 'min']]])('leaves a value that has changed while the first one was held back: %s', (names) => {
    const element = limited();
    const draw = component(element, names);
    draw({ min: 60, value: 70 });
    draw({ min: 60 });
    element.value = 65;
    draw({});
    expect(element).toMatchObject({ min: 0, value: 65 });
  });

  it.each([
    [['min', 'value', 'route'], { route: 'a' }], [['value', 'min', 'route'], { route: 'a' }],
    [['min', 'value', 'route'], { min: 60, route: 'a' }], [['value', 'min', 'route'], { min: 60, route: 'a' }],
  ])('leaves a value that has changed and is the same again later: %s, seen with %j', (names, seen) => {
    const element = limited();
    const draw = component(element, names);
    draw({ min: 60, value: 70, route: 'a' });
    draw({ min: 60, route: 'a' });
    element.value = 65;
    draw(seen);
    expect(element.value).toBe(65);
    element.value = 60;
    draw({});
    expect(element).toMatchObject({ min: 0, value: 60 });
  });

  it.each([[['min', 'value']], [['value', 'min']]])('brings back a first value also when the limit has changed meanwhile: %s', (names) => {
    const element = limited();
    const draw = component(element, names);
    for (const props of [{ min: 60, value: 70 }, { min: 60 }, { min: 80 }, { min: 70 }, {}]) draw(props);
    expect(element).toMatchObject({ min: 0, value: 50 });
  });

  it('brings a first value back also when the property could not be read in between', () => {
    const at = { min: 0, value: 50, broken: false };
    const element = {
      get min() { return at.min; }, set min(next) { at.min = next; at.value = Math.max(at.value, next); },
      get value() { if (at.broken) throw new Error('not now'); return at.value; }, set value(next) { at.value = Math.max(at.min, next); },
    };
    const draw = component(element, ['min', 'value']);
    draw({ min: 60, value: 70 });
    draw({ min: 60 });
    at.broken = true;
    draw({ min: 60 });
    at.broken = false;
    draw({});
    expect(at).toMatchObject({ min: 0, value: 50 });
  });

  it('leaves a value that has changed after the limit did', () => {
    const element = limited();
    const draw = component(element, ['min', 'value']);
    for (const props of [{ min: 60, value: 70 }, { min: 60 }, { min: 80 }]) draw(props);
    element.value = 85;
    draw({});
    expect(element).toMatchObject({ min: 0, value: 85 });
  });

  /** Draws `before`, and then `steps`, in which a listener of the page sets the value to 85 as soon as `min` is written. */
  const listened = (names, before, steps) => {
    const at = { min: 0, value: 50 };
    let listener = () => {};
    const element = {
      get min() { return at.min; }, set min(next) { at.min = next; at.value = Math.max(at.value, next); listener(); },
      get value() { return at.value; }, set value(next) { at.value = Math.max(at.min, next); },
    };
    const draw = component(element, names);
    for (const props of before) draw(props);
    listener = () => { listener = () => {}; element.value = 85; };
    for (const props of steps) draw(props);
    return at;
  };
  const orders = [['min', 'value', 'route'], ['value', 'route', 'min']];
  const held = [{ min: 60, value: 70, route: 'a' }, { min: 60, route: 'a' }];

  it.each(orders.flatMap((names) => [
    [names, held, [{ min: 80, route: 'a' }, {}]], [names, held, [{ min: 80, route: 'a' }, { min: 70 }, {}]],
    ...[[{ min: 80, route: 'a' }, {}], [{ min: 80, route: 'a' }, { min: 70 }, {}], [{ min: 80 }, {}], [{}]].map((steps) => [names, [...held, { min: 70, route: 'a' }], steps]),
    [names, [...held, { min: 70, route: 'a' }, { min: 70 }], [{}]], // another one is left out in between
  ]))('leaves a value that a listener sets while another property is written: %j, after %j, in %j', (names, before, steps) => {
    expect(listened(names, before, steps)).toEqual({ min: 0, value: 85 });
  });

  it.each(orders)('writes the first value over one that a listener sets as the limit goes, where the limit has never changed (open, #8773 A11): %s, %s, %s', (...names) => {
    expect(listened(names, held, [{}])).toEqual({ min: 0, value: 50 });
  });

  /** A range with steps, which are counted from `min`, as HTML has it. */
  const stepped = (step) => {
    const at = { min: 0, max: 100, value: 50 };
    const set = (next) => {
      const steps = Math.round((Math.max(at.min, Math.min(at.max, next)) - at.min) / step);
      at.value = at.min + step * Math.min(steps, Math.floor((at.max - at.min) / step));
    };
    return {
      get min() { return at.min; }, set min(next) { at.min = next; set(at.value); }, get max() { return at.max; }, set max(next) { at.max = next; set(at.value); },
      get value() { return at.value; }, set value(next) { set(next); },
    };
  };
  it.each([['min', 'max', 'value'], ['value', 'max', 'min']].flatMap((names) => [
    [names, 10, [{ min: 65, value: 85 }, { min: 65 }]], [names, 5, [{ min: 62, value: 82 }, { min: 62 }]], [names, 10, [{ min: 65, value: 85 }, { min: 65 }, { min: 65 }]],
    [names, 10, [{ max: 45, value: 20 }, { max: 45 }]], [names, 10, [{ min: 5, max: 45, value: 25 }, { min: 5, max: 45 }]], [names, 10, [{ min: 60, value: 80 }, { min: 60 }, { min: 80 }]],
  ]))('brings back the first value of a range that rounds to its steps: %j, steps of %d, after %j', (names, step, before) => {
    const element = stepped(step);
    const draw = component(element, names);
    for (const props of [...before, {}]) draw(props);
    expect(element).toMatchObject({ min: 0, max: 100, value: 50 });
  });

  it.each([[['limit', 'value']], [['value', 'limit']]])('brings back a first value where a limit sets the value beside itself: %s', (names) => {
    const at = { limit: 0, value: 50 };
    const element = {
      get limit() { return at.limit; }, set limit(next) { at.limit = next; at.value = next + 10; },
      get value() { return at.value; }, set value(next) { at.value = next; },
    };
    const draw = component(element, names);
    for (const props of [{ limit: 60, value: 80 }, { limit: 60 }, {}]) draw(props);
    expect(at).toEqual({ limit: 0, value: 50 });
  });

  it('writes a first value back once when it was given again in between', () => {
    const element = limited();
    const draw = component(element, ['min', 'value']);
    for (const props of [{ min: 60, value: 70 }, { min: 60 }, { min: 60, value: 60 }]) draw(props);
    const writes = vi.spyOn(element, 'value', 'set');
    draw({ min: 60 });
    expect(writes.mock.calls).toEqual([[50], [50]]); // and once more, as for every one that is held back
  });

  it.each([[['min', 'value']], [['value', 'min']]])('forgets what was held back when it is given again: %s', (names) => {
    const element = limited();
    const draw = component(element, names);
    draw({ min: 60, value: 70 });
    draw({ min: 60 });
    draw({ min: 60, value: 60 });
    const writes = vi.spyOn(element, 'value', 'set');
    draw({ value: 60 });
    expect(writes.mock.calls).toEqual([[60]]);
    expect(element).toMatchObject({ min: 0, value: 60 });
  });

  it('clears one that the element has taken over by then', () => {
    const element = {};
    const draw = component(element);
    draw({ entries: ['a'] });
    let held = element.entries;
    delete element.entries;
    Object.setPrototypeOf(element, { get entries() { return held; }, set entries(value) { held = value; } });
    draw({});
    expect(held).toBe(undefined);
  });
});

describe('attributes and properties of different names', () => {
  const view = {
    kind: 'class', name: 'ViewSample', customElement: true, tagName: 'view-sample',
    attributes: [
      { name: 'scroll', fieldName: 'scrollMode', type: { text: 'string' } },
      { name: 'keep-alive', fieldName: 'keepAlive', type: { text: 'boolean' } },
    ],
    members: [
      { kind: 'field', name: 'scrollMode', readonly: true, type: { text: 'string' } },
      { kind: 'field', name: 'shownRoute', readonly: true, type: { text: 'object' } },
    ],
  };

  // Neither React nor Vue is installed here, so nothing here shows what either of them does with a wrapper (#8773).
  it('writes attributes by their own name, in a way that sets no property', () => {
    expect(generateWrapper(view, 'react')).toContain('{ ref: $ref, "sCROLL": scrollMode, "kEEP-ALIVE": keepAlive }');
    const vue = generateWrapper(view, 'vue');
    expect(vue).toContain('"^scroll": props.scrollMode,');
    expect(vue).toContain('"^keep-alive": props.keepAlive === true ? \'\' : props.keepAlive === false ? null : props.keepAlive,');
  });

  it.each([
    ['café', 'cAFé'],
    ['straße', 'sTRAßE'],
    ['ﬃ-value', 'ﬃ-vALUE'],
    ['cafe\u0301', 'cAFE\u0301'],
    ['CAFÉ', 'cAFÉ'],
    ['ONÉ', 'oNÉ'],
    ['onİ', 'oNİ'],
    ['onK', 'oNK'],
  ])('preserves non-ASCII attribute names in React: %s', (name, key) => {
    const source = generateWrapper({
      ...view, attributes: [{ name, fieldName: 'label', type: { text: 'string' } }], members: [],
    }, 'react');
    expect(source).toContain(`"${key}": label`);
    const { code } = transformSync(source.replace(/^import .*$/m, ''), { loader: 'tsx', format: 'cjs' });
    const module = { exports: {} };
    // Capture the actual generated binding without requiring React in this tooling package.
    new Function('module', 'React', 'useRef', 'useLayoutEffect', code)(module,
      { createElement: (_tag, { ref, ...attributes }) => attributes }, () => ({ current: null }), () => {});
    const bindings = module.exports.default({ label: 'supplied value' });
    expect(bindings).toEqual({ [key]: 'supplied value' });
  });

  it('preserves non-ASCII attribute names in React', () => {
    const source = generateWrapper({
      ...view, attributes: [{ name: 'café', fieldName: 'label', type: { text: 'string' } }], members: [],
    }, 'react');
    expect(source).toContain('"cAFé": label');
    const { code } = transformSync(source.replace(/^import .*$/m, ''), { loader: 'tsx', format: 'cjs' });
    const module = { exports: {} };
    const element = document.createElement('view-sample');
    // Exercise the emitted binding with an attribute writer, not a full React renderer.
    // The source assertion above is essential: happy-dom also lowercases non-ASCII letters.
    new Function('module', 'React', 'useRef', 'useLayoutEffect', code)(module,
      { createElement: (_tag, { ref, ...attributes }) => {
        Object.entries(attributes).forEach(([name, value]) => element.setAttribute(name, value));
        return element;
      } }, () => ({ current: null }), () => {});
    expect(module.exports.default({ label: 'supplied value' })).toBe(element);
    expect(element.getAttributeNames()).toEqual(['café']);
    expect(element.getAttribute('café')).toBe('supplied value');
  });

  it('keeps an attribute name with letters outside ASCII in Vue', () => {
    const declaration = { ...view, attributes: [{ name: 'café', fieldName: 'label', type: { text: 'string' } }], members: [] };
    expect(generateWrapper(declaration, 'vue')).toContain('"^café": props.label,');
    expect(given(declaration, 'vue', 'café', { label: 'supplied value' }).value).toBe('supplied value');
  });

  describe('text in the attribute and a boolean in the property of the same name', () => {
    const both = (attribute, property, more = {}) => ({
      ...view, attributes: [{ name: 'pressed', type: { text: attribute } }], members: [{ kind: 'field', name: 'pressed', type: { text: property }, ...more }],
    });

    it.each([['string', 'boolean'], ['string | null', 'boolean | undefined'], ["'true' | 'false'", 'true | false']])('takes the boolean and sets the property: %s, %s', (attribute, property) => {
      const react = generateWrapper(both(attribute, property), 'react');
      expect(react).toContain(`/** property */ pressed?: ${property};`);
      expect(react).toContain('["pressed", pressed],');
      expect(react).not.toMatch(/\/\*\* attribute \*\/|"pRESSED"/);
      const vue = generateWrapper(both(attribute, property), 'vue');
      expect(vue).toContain('pressed: { type: Boolean, required: false, default: undefined },');
      expect(vue).not.toContain('"^pressed"');
    });

    it.each([
      ['a boolean attribute', 'boolean', 'boolean'], ['text in both', 'string', 'string'], ['a property that also takes text', 'string', 'string | boolean'],
      ['an attribute that also takes a number', 'string | number', 'boolean'], ['an attribute with a third word', "'true' | 'false' | 'mixed'", 'boolean'], ['a read-only property', 'string', 'boolean', { readonly: true }],
    ])('writes the attribute for %s', (_name, ...types) => {
      expect(generateWrapper(both(...types), 'react')).toContain('"pRESSED": pressed');
      expect(generateWrapper(both(...types), 'vue')).toContain('"^pressed": props.pressed');
    });

    it('still refuses a type for React that is not one TypeScript type', () => {
      expect(() => generateWrapper(both('string!', 'boolean'), 'react')).toThrow('the attribute "pressed" of <view-sample> has a type that is not one TypeScript type');
      expect(generateWrapper(both('string!', 'boolean'), 'vue')).toContain('pressed: { type: Boolean');
    });

    it.each(TARGETS)('still refuses two attributes for the same property (%s)', (target) => {
      const one = both('string', 'boolean');
      const two = { ...one, attributes: [...one.attributes, { name: 'on', fieldName: 'pressed', type: { text: 'string' } }] };
      expect(() => generateWrapper(two, target)).toThrow('two names that become one, "pressed": "pressed" and "on"');
    });

    it.each(TARGETS)('refuses a property whose prop has the name of another attribute (%s)', (target) => {
      const declaration = {
        ...view, attributes: [{ name: 'foo_bar', fieldName: 'foo_bar', type: { text: 'string' } }, { name: 'foo-bar', type: { text: 'string' } }],
        members: [{ kind: 'field', name: 'foo_bar', type: { text: 'boolean' } }],
      };
      expect(() => generateWrapper(declaration, target)).toThrow('two names that become one, "fooBar": "foo_bar" and "foo-bar"');
      expect(() => generateWrapper({ ...declaration, attributes: declaration.attributes.slice(0, 1) }, target)).not.toThrow();
      const sameField = [declaration.attributes[0], { name: 'other', fieldName: 'foo_bar', type: { text: 'boolean' } }];
      for (const attributes of [sameField, [...sameField].reverse()]) expect(() => generateWrapper({ ...declaration, attributes }, target)).toThrow('two names that become one, "foo_bar"');
    });
  });

  it.each(TARGETS)('leaves out read-only properties (%s)', (target) => {
    expect(generateWrapper(view, target)).not.toContain('shownRoute');
  });

  const entries = (text, settable, target) => generateWrapper({
    ...view, attributes: [{ name: 'entries', type: { text } }], members: settable ? [{ kind: 'field', name: 'entries', type: { text } }] : [],
  }, target);
  const PROPERTY = /\["entries", (?:props\.)?entries\],/;
  const ATTRIBUTE = /"eNTRIES": entries|"\^entries": props\.entries/;

  // Vue is told of them; a file of TypeScript can't hold them.
  it.each(['function(string): number', 'Array.<string>', '?string[]', 'string[]!', '...string[]', '{ a: string = 1 }[]', '{ [f()]: string }', '(a = 1) => void', '(a: *) => void', '{ [`${f()}`]: string }'])('reads the type %s for Vue, and refuses it for React', (text) => {
    expect(entries(text, true, 'vue')).toMatch(PROPERTY);
    expect(() => entries(text, true, 'react')).toThrow('the property "entries" of <view-sample> has a type that is not one TypeScript type');
    for (const target of TARGETS) expect(() => entries(text, false, target)).toThrow('which no attribute can hold');
  });

  it.each(['typeof #x', '{ a: typeof b.#c }'])('refuses the type %s of a property for React', (text) => {
    expect(() => generateWrapper({ ...view, attributes: [], members: [{ kind: 'field', name: 'entries', type: { text } }] }, 'react')).toThrow('not one TypeScript type');
  });

  it.each(["import('x')", "typeof import('x')", "import('x', { with: { a: 'b' } })", '{ get a(): string { f() } }', '{ get a(): string }', '<T extends ~f()>() => void', 'Array .<string>', 'asserts a is string', 'a is string', '{ b: asserts a is string }',
    '{ [-f()]: string }', '{ [`a${b}`]: string }', '{ [a?.b]: string }', '(public a: string) => void', '-a', '{ \\u0061: string }', '(a: string = b) => void',
    '(readonly a: string) => void', '{ abstract a: string }', '{ in a: string }', '{ readonly a(): void }',
    '<out T>(a: T) => T', '{ const a: string }', '({ a }: Row) => void', '([a]: Row[]) => void', '{ set a(b: string) }', '{ [-1]: string }', '{\n  /** a note */\n  [f()]: string }', '<const T extends typeof f()>(a: T) => T'])('refuses the type %s of a property for React, as it is not on the list', (text) => {
    expect(() => generate({ ...view, attributes: [], members: [{ kind: 'field', name: 'entries', type: { text } }] }, 'react')).toThrow('<view-sample> has a type that is not one TypeScript type');
  });

  it.each(['any', 'bigint', 'never', 'null', 'object', 'symbol', 'undefined', 'unknown', 'void', 'true', '-1', '1n', '-1n', '`a`', '`a${string}b${number}c`', 'Row.Name<string>', 'typeof a.b<string>', 'keyof Row', 'readonly string[]', 'unique symbol',
    '[a: string, b?: number, ...c: string[]]', '[string?, ...number[]]', "Row['a']", '{ readonly [K in keyof Row as `x-${K}`]?: Row[K] }', '{ -readonly [K in Row]-?: string }', '{ +readonly [K in Row]+?: string }', '{ (a: string): void; new (): Row; b?(c: this): void; [key: string]: unknown }',
    'A extends (infer B extends string)[] ? B : never', '<T extends Row = Row>(a: T, ...b: T[]) => a is T', '(a: unknown) => asserts a is Row', '(this: Row) => this is Row', 'abstract new () => Row', '{ /** a note */ a: string }',
    '<const T>(a: T) => T', 'new <const T extends readonly Row[] = []>(a: T) => T', '{ b<const T, const U>(a: T, b: U): T }', '{\n  /** a note */\n  a: string;\n  /** @deprecated */\n  b(): void }', '(/** a note */ a: string) => void'])('writes the type %s of a property', (text) => {
    expect(generateWrapper({ ...view, attributes: [], members: [{ kind: 'field', name: 'entries', type: { text } }] }, 'react')).toContain(`/** property */ entries?: ${text};`);
  });

  it('refuses a declaration without a name', () => {
    for (const target of TARGETS) for (const name of [undefined, '', 1]) expect(() => generate({ ...view, name }, target)).toThrow('the declaration of <view-sample> has no name');
  });

  it.each(['{ [Symbol.iterator]: string }', '{ [KEY]: string }', "{ ['a-b']: string }", '{ [1]: string }'])('writes the type %s', (text) => {
    expect(entries(text, true, 'react')).toContain(`/** property */ entries?: ${text};`);
  });

  it.each(['string[]', 'number[]', 'boolean[]', 'Array<number>', 'readonly number[]', 'ReadonlyArray<string>', '[number, number]', '(string | number)[]', '({ a: string } | null)[]',
    '{ min: number }', 'Record<string, number>', 'object', 'Row & { min: number }', "('a' | 'b')[] | null", '{ a: string[] } | undefined',
    'Readonly<string[]>', 'Partial<{ min: number }>', 'array', 'typeof SIZES[]', '(Row extends string ? A : B)[]', 'Object', "['a']", 'Array<string> & Row', '(() => void)[]',
    'Record<string, number> & Row', 'Row & Record<string, number>', 'Row & Record<string, number[]> & Other', 'Partial<Record<string, number>> & Row', 'Row & Partial<{ min: number }>',
    'Row & ReadonlyArray<string>', 'Map<string, number>', 'Row & Map<string, number>', 'Set<string> & Row', 'ReadonlySet<string> | null', 'ReadonlyMap<string, Row>', 'WeakMap<object, string>'])(
    'sets %s by its property, and refuses it where there is none',
    (text) => {
      for (const target of TARGETS) {
        expect(entries(text, true, target)).toMatch(PROPERTY);
        expect(entries(text, true, target)).not.toMatch(ATTRIBUTE);
        expect(() => entries(text, false, target)).toThrow('"entries" of <view-sample>');
      }
    }
  );

  // Blanks, new lines, comments and the order say nothing about a type.
  it.each([
    ['string[]', ['(\n  string\n)[]', '(string)[]', '| string[]', '| null\n  | string[]', 'readonly (string)[] | undefined', 'string[/* any */]', 'string[] // the names']],
    ['Array<string> & Iterable<string>', ['Array<string>\n& Iterable<string>', 'Array<string>&Iterable<string>', 'Iterable<string>\t&\r\n  Array<string>', '& Iterable<string>\n& Array<string>', '(Iterable<string> & (Array<string>))']],
    ['Record<string, number> & Row', ['Row\n  & Record<\n    string,\n    number\n  >', '{ [key: string]: number } & Row', 'Row & (Map<string, () => void> | null)', '(Row | null) & { a: 1 }']],
    // Names that every object in JavaScript has, or that end a type elsewhere.
    ['Array<{ toString(): string }>', ['toString', 'valueOf', 'constructor', 'hasOwnProperty', '__proto__', 'length', 'size'].flatMap((name) => [`{ ${name}(): string }[]`, `{ ${name}: () => void }`, `Array<${name}>`])],
  ])('reads %s in the same way however it is written', (_, spellings) => {
    for (const text of spellings) for (const target of TARGETS) {
      expect(entries(text, true, target), text).toMatch(PROPERTY);
      expect(entries(text, true, target), text).not.toMatch(ATTRIBUTE);
      expect(() => entries(text, false, target), text).toThrow('"entries" of <view-sample>');
    }
  });

  it.each(['{ (value: string): number }', '{ label: string; (value: string): number }', '{ (value: string): number, label: string }', '{ label: string, (value: string): number }', '{ new (value: string): Row }', '{ label: string; new <T>(): T[] }', '{ <T>(value: T): T }',
    '{\n  label: string\n  (value: string): number\n}', '{\n  label: { a: 1 }[]\n  new (): Row\n}', '{ a(): void\n (): void }', '{ (): void } | null',
    '{ label: string } & ((value: string) => number)', '((value: string) => number) & { label: string }', '{ label: string }\n& (<T>(value: T) => string | T[])', 'Row & (new () => Row)', 'Row & Function',
    'null | ((value: string) => number)', '(\n  value: string,\n) => number', 'abstract new () => Row'])('sets the function %s by its property, and refuses it where there is none', (text) => {
    for (const target of TARGETS) {
      expect(entries(text, true, target)).toMatch(PROPERTY);
      expect(() => entries(text, false, target)).toThrow('which no attribute can hold');
    }
    expect(entries(text, true, 'vue')).toMatch(/entries: \{ type: (?:Function|null),/);
  });

  it.each(['{ call(value: string): number }', '{ new: (value: string) => number }', '{ new?: string; call?<T>(): T }', '{ a: (value: string) => number; b: new () => Row }', '{ a:\n  (value: string) => number\n  b: string }',
    '{ a: string |\n (() => void) }', '{ a: (b: string) =>\n  (string)\n  b: 1 }', '{ readonly [key: string]: () => void }', '{ [K in keyof Row]:\n  (Row[K]) }', '{ call\n  (value: string): number }', '{ a: 1; call\n  (value: string): number }'])('takes %s for an object, not for a function', (text) => {
    for (const target of TARGETS) {
      expect(entries(text, true, target)).toMatch(PROPERTY);
      expect(() => entries(text, false, target)).toThrow('"entries" of <view-sample>');
    }
  });

  it.each(['string[', 'string)', '(string[]', 'Array<string', '[}', 'string[] string', '=> string[]', '(', '#', "'", '('.repeat(100_000)])('writes no text that is no type: %.20s', (text) => {
    for (const settable of [true, false]) {
      expect(entries(text, settable, 'vue')).toMatch(ATTRIBUTE);
      expect(() => entries(text, settable, 'react')).toThrow('the attribute "entries" of <view-sample> has a type that is not one TypeScript type');
    }
  });

  it.each(["'record' | 'play'", "'object' | 'text'", "'array' | 'grid'", "'a[]' | '{'", 'string & Record<string, number>', "Record<string, 'a'>['b']", 'string | null', "Row['name']", 'number', 'String', 'Boolean', 'Number', 'true', 'false', 'true | null', 'string | Row',
    'typeof SIZES[number]', 'Row[keyof Row]', 'Row[number]["name"]', 'string & {}', "string & { brand: 'x' }", '`a-${string[]}`', 'Row extends string[] ? A : B', 'keyof string[]', 'string[] extends Row ? A : B'])(
    'writes %s as an attribute, with a property or without',
    (text) => {
      for (const target of TARGETS) {
        for (const settable of [true, false]) expect(entries(text, settable, target)).toMatch(ATTRIBUTE);
      }
    }
  );

  it.each(['string | string[]', 'keyof Row | string[]', 'number | [number, number]', '(string | string[]) | null', 'string | { a: string }'])(
    'sets %s by its property, or writes the text that it also takes',
    (text) => {
      for (const target of TARGETS) {
        expect(entries(text, true, target)).toMatch(PROPERTY);
        expect(entries(text, false, target)).toMatch(/\$text\("entries", (?:props\.)?entries\)/);
      }
    }
  );

  const written = (name, target, type = 'string', fieldName) => generateWrapper({ ...view, attributes: [{ name, fieldName, type: { text: type } }], members: [] }, target);

  it.each(['onclick', 'ONCLICK', 'onPointerDown', 'ontouchstart', 'onwebkitanimationend', 'onbegin', 'onmsgesturestart', 'onMSPointerDown'])('refuses the event handler %s as an attribute', (name) => {
    for (const target of TARGETS) for (const fieldName of [undefined, 'onClick', 'action']) expect(() => written(name, target, 'string', fieldName)).toThrow(`"${name}" of <view-sample>`);
  });

  // Old names, made-up ones and ones in capitals: `on` and letters only.
  it.each(['onerror', 'onload', 'ontouchforcechange', 'onsomethingnew', 'onxyz', 'ONXYZ', 'OnXyz', 'onXYZ', 'ononce', 'onlyy'])('refuses %s, and says what to do', (name) => {
    for (const target of TARGETS) expect(() => written(name, target)).toThrow(`"${name}" of <view-sample> may be an event handler of HTML, which no wrapper writes; choose another name or one with a hyphen`);
  });

  it.each(['once', 'online', 'only', 'ontop', 'onTop', 'ONCE', 'on-time', 'one-way', 'on', 'on2'])('writes %s', (name) => {
    for (const target of TARGETS) expect(() => written(name, target)).not.toThrow();
  });

  it.each(['() => void', 'Function', 'string | (() => void)', 'string[]'])('refuses a handler attribute also where its type is %s', (type) => {
    for (const name of ['onclick', 'onxyz']) for (const target of TARGETS) for (const members of [[], [{ kind: 'field', name: 'action', type: { text: type } }]]) {
      const declaration = { ...view, attributes: [{ name, fieldName: 'action', type: { text: type } }], members };
      expect(() => generateWrapper(declaration, target)).toThrow(`"${name}" of <view-sample> may be an event handler`);
    }
  });

  it.each(['', 'a b', 'it\'s', 'a"b', 'a\\b', 'a/b', 'a=b', 'a>b', 'a\nb', 'a\u0000b', 'a\uffffb', "x': alert(1), 'y", '@url', '1a', '-a', '.a', 'a@b', '\u00b5', 'a\u{20000}'])('refuses the name %j, which not every browser can set', (name) => {
    for (const target of TARGETS) expect(() => written(name, target, 'string', 'label')).toThrow('<view-sample> has an attribute name that not every browser can set, at attributes[0].name');
  });

  it.each(['_a', ':a', 'a.b', 'a:b', 'a-1', '\u00e9t\u00e9'])('accepts the name %j', (name) => {
    for (const target of TARGETS) expect(() => written(name, target, 'string', 'label')).not.toThrow();
  });

  const strings = (names, members = []) => ({ ...view, attributes: names.map((name, at) => ({ name, fieldName: `label${at}`, type: { text: 'string' } })), members });

  it.each([
    ['url', 'uRL'], ['scroll', 'sCROLL'], ['keep-alive', 'kEEP-ALIVE'], ['online', 'oNLINE'], ['URL', 'uRL'],
    ['x', 'X'], ['x-1', 'X-1'], ['_x', '_X'], ['a_', 'A_'], ['dx', 'dX'], ['_', '_'],
  ])('passes %s to React as %s', (name, key) => {
    expect(generateWrapper(strings([name]), 'react')).toContain(`{ ref: $ref, "${key}": label0 }`);
  });

  it.each([['url', 'URL'], ['a', 'a']])('refuses in HTML attributes that are one: %s and %s', (first, second) => {
    for (const target of TARGETS) {
      expect(() => generateWrapper(strings([first, second]), target)).toThrow(`<view-sample> has two attributes that are one in HTML: "${first}" and "${second}"`);
    }
  });

  it.each([['url', 'uRL', 'field'], ['dx', 'dX', 'method'], ['x', 'X', 'field']])('refuses for React the attribute %s beside a declared member %s', (name, member, kind) => {
    for (const more of [{}, { readonly: true }, { privacy: 'private' }]) {
      const declaration = strings([name], [{ kind, name: member, ...more }]);
      expect(() => generateWrapper(declaration, 'react')).toThrow(`<view-sample> has a property "${member}", the spelling under which React would write the attribute "${name}"`);
      expect(() => generateWrapper(declaration, 'vue')).not.toThrow();
    }
    expect(() => generateWrapper(strings([name], [{ kind, name: member, static: true }]), 'react')).not.toThrow();
  });

  it.each(['a b', 'x }: any) { alert(1); ({', '1a', '$ref'])('refuses the field name %j', (fieldName) => {
    for (const target of TARGETS) {
      expect(() => generateWrapper({ ...view, attributes: [{ name: 'a', fieldName }], members: [] }, target)).toThrow('has a field name that the wrapper cannot use, at attributes[0].fieldName');
    }
  });

  // Parses the wrapper and runs it with stand-ins, so that the names are read as JavaScript reads them.
  it('writes every name of the manifest as the text that it is', () => {
    const odd = 'a\'"\\b';
    const tagName = 'view-sample';
    const declaration = {
      kind: 'class', name: 'ViewSample', customElement: true, tagName,
      attributes: [], members: [{ kind: 'field', name: odd, type: { text: 'string' } }], events: [{ name: odd }],
    };
    const load = (target, names, values) => {
      const source = generateWrapper(declaration, target);
      const { code } = transformSync(source.replace(/^import .*$/gm, ''), { loader: wrapperExtension(target), format: 'cjs' });
      const module = { exports: {} };
      new Function('module', ...names, code)(module, ...values);
      return module.exports.default;
    };

    const listened = [];
    let drawn;
    let effect;
    const element = { addEventListener: (name) => listened.push(name), removeEventListener: () => {} };
    load('react', ['React', 'useRef', 'useLayoutEffect'], [
      { createElement: (tag, { ref }) => { drawn = tag; ref.current = element; } },
      (value) => ({ current: value }),
      (run) => { effect = run; },
    ])({ ab: 'given', onAb: () => {} });
    effect();
    expect([drawn, listened, element[odd]]).toEqual([tagName, [odd], 'given']);

    const emitted = [];
    const component = load('vue', ['defineComponent', 'h'], [(options) => options, (tag, props) => [tag, props]]);
    const [tag, props] = component.setup({ ab: 'given' }, { slots: {}, emit: (name) => emitted.push(name) })();
    props[`on:${odd}`]({});
    const vueElement = {};
    props.onVnodeBeforeMount({ el: vueElement });
    expect([tag, component.emits, emitted, vueElement[odd]]).toEqual([tagName, [odd], [odd], 'given']);
  });

  // The words that the wrapper had for its own variables.
  it('draws properties that are named like the wrapper\'s own variables', () => {
    const names = ['el', 'cleanups', 'first', 'back', 'none', 'given', 'ever', 'look', 'ref'];
    const source = generateWrapper({
      kind: 'class', name: 'ViewSample', customElement: true, tagName: 'view-sample',
      attributes: [], members: names.map((name) => ({ kind: 'field', name, type: { text: 'string' } })), events: [{ name: 'change' }],
    }, 'react');
    const { code } = transformSync(source.replace(/^import .*$/m, ''), { loader: 'tsx', format: 'cjs' });
    const module = { exports: {} };
    let effect;
    const element = { addEventListener: () => {}, removeEventListener: () => {} };
    new Function('module', 'React', 'useRef', 'useLayoutEffect', code)(module,
      { createElement: (_tag, { ref }) => { ref.current = element; } }, (value) => ({ current: value }), (run) => { effect = run; });
    module.exports.default({ ...Object.fromEntries(names.map((name) => [name === 'ref' ? 'elementRef' : name, `is ${name}`])), onChange: () => {} });
    effect();
    expect(names.map((name) => element[name])).toEqual(names.map((name) => `is ${name}`));
  });

  it('does not take a value for the first one that setting another property made readable', () => {
    let kept;
    const element = {
      get entries() { if (kept === undefined) throw new Error('no content yet'); return kept; },
      set entries(value) { kept = value; },
      set route(value) { kept ??= 'made by route'; },
    };
    const source = generateWrapper({
      kind: 'class', name: 'ViewSample', customElement: true, tagName: 'view-sample',
      attributes: [], members: ['entries', 'route'].map((name) => ({ kind: 'field', name, type: { text: 'string' } })),
    }, 'react');
    const { code } = transformSync(source.replace(/^import .*$/m, ''), { loader: 'tsx', format: 'cjs' });
    const module = { exports: {} };
    const refs = [];
    let next = 0;
    let effect;
    new Function('module', 'React', 'useRef', 'useLayoutEffect', 'reportError', code)(module,
      { createElement: (_tag, { ref }) => { ref.current = element; } }, (value) => (refs[next++] ??= { current: value }), (run) => { effect = run; }, () => {});
    for (const props of [{ route: 'a' }, { route: 'a', entries: 'b' }, { route: 'a' }]) { next = 0; module.exports.default(props); effect(); }
    expect(kept).toBe('b'); // the first value could not be read, so the last one stays
  });

  const parses = (source, target) => transformSync(source, { loader: wrapperExtension(target), format: 'cjs' }).code;
  const fields = (...names) => names.map((name) => ({ kind: 'field', name, type: { text: 'string' } }));
  const of = (attributes, members = [], events = []) => ({ ...view, attributes: attributes.map((name) => ({ name, type: { text: 'string' } })), members, events: events.map((name) => ({ name })) });

  it.each(['class', 'for', 'default', 'new', 'arguments', 'undefined', 'string', 'object', 'react', 'react-dom'])('writes a file that parses for the name %s', (name) => {
    for (const declaration of [of([name]), of([], fields(name))]) for (const target of TARGETS) parses(generateWrapper(declaration, target), target);
  });

  it('reads a prop that is a word of JavaScript, or that the React wrapper calls, under another name', () => {
    const names = ['class', 'for', 'undefined', 'reportError', 'useRef', 'React', 'Object', 'Map', 'Set', 'String'];
    const declaration = { ...view, attributes: names.slice(0, 2).map((name) => ({ name, type: { text: 'string' } })), members: names.slice(2).map((name) => ({ kind: 'field', name, type: { text: 'string' } })), events: [] };
    declaration.attributes.push({ name: 'aria-busy', fieldName: 'useLayoutEffect', type: { text: 'boolean' } });
    // Members' prop names begin small; the capitals are given as field names.
    declaration.members = fields('undefined', 'reportError', 'useRef');
    declaration.attributes.push(...names.slice(5).map((name, at) => ({ name: `data-${at}`, fieldName: name, type: { text: 'string' } })));
    const code = parses(generateWrapper(declaration, 'react').replace(/^import .*$/m, ''), 'react');
    const module = { exports: {} };
    let effect;
    let attributes;
    const element = {};
    new Function('module', 'React', 'useRef', 'useLayoutEffect', code)(module,
      { createElement: (_tag, { ref, ...rest }) => { ref.current = element; attributes = rest; } }, (value) => ({ current: value }), (run) => { effect = run; });
    const given = ['class', 'for', 'undefined', 'reportError', 'useRef', 'useLayoutEffect', 'React', 'Object', 'Map', 'Set', 'String'];
    module.exports.default(Object.fromEntries(given.map((name) => [name, name])));
    effect();
    expect(Object.values(attributes)).toEqual(['class', 'for', 'useLayoutEffect', 'React', 'Object', 'Map', 'Set', 'String']);
    expect({ ...element }).toEqual({ undefined: 'undefined', reportError: 'reportError', useRef: 'useRef' });
  });

  it.each([
    ['two attributes', of(['a-b', 'aB']), 'aB', 'a-b', 'aB', TARGETS],
    ['two properties', of([], fields('a-b', 'aB')), 'aB', 'a-b', 'aB', TARGETS],
    ['an attribute and a property', of(['a-b'], fields('a-b')), 'aB', 'a-b', 'a-b', TARGETS],
    ['two events', of([], [], ['a-b', 'aB']), 'onAB', 'a-b', 'aB', TARGETS],
    ['the content and a property', of([], fields('children')), 'children', 'children', 'children', ['react']],
    ['a property and an event', of([], fields('onDone'), ['done']), 'onDone', 'onDone', 'done', ['react']],
  ])('refuses %s that become one, and names them', (_, declaration, made, first, second, targets) => {
    for (const target of targets) expect(() => generateWrapper(declaration, target)).toThrow(`<view-sample> has two names that become one, "${made}": "${first}" and "${second}"`);
  });

  it.each(['_', '-1', '1'])('refuses the property %j, of which no prop name can be made', (name) => {
    for (const target of TARGETS) expect(() => generateWrapper(of([], fields(name)), target)).toThrow('<view-sample> has a name that no prop name can be made of, at members[0].name');
  });

  it.each(['function', 'function | null', 'string | function'])('writes a file that parses for the type %s of a contract', (type) => {
    const declaration = of([], [{ kind: 'field', name: 'load', type: { text: type } }]);
    for (const target of TARGETS) parses(generateWrapper(declaration, target), target);
    expect(generateWrapper(declaration, 'react')).toContain(`load?: ${type.replace('function', 'Function')};`);
  });

  // Every block contract of this repository, as a custom element whether or not it is one yet.
  it('writes a file that parses for every block contract', () => {
    const folder = join(dirname(fileURLToPath(import.meta.url)), '../../../src/_data/blocks');
    const entries = (value) => (Array.isArray(value) ? value.map((e) => (typeof e === 'string' ? { name: e } : e)) : Object.entries(value || {}).map(([name, e]) => ({ name, ...(typeof e === 'object' ? e : {}) })));
    const typed = (e) => ({ name: e.name, ...(e.type ? { type: { text: e.type } } : {}), ...(e.fieldName ? { fieldName: e.fieldName } : {}) });
    const files = readdirSync(folder).filter((file) => file.endsWith('.json'));
    expect(files.length).toBeGreaterThan(0);
    for (const file of files) {
      const block = JSON.parse(readFileSync(join(folder, file), 'utf8'));
      // Two elements of a block may each send an event of the same name. So each element is written with its own events, and
      // those that name no element with every one of them.
      const events = entries(block.events);
      const tags = [...new Set(events.flatMap((e) => e.on || []))];
      for (const tag of tags.length ? tags : [`we-${block.id}`]) {
        const own = events.filter((e) => !e.on || e.on.includes(tag));
        const declaration = {
          kind: 'class', name: block.exports?.[0] || block.name, customElement: true, tagName: tag,
          attributes: entries(block.attributes).map(typed),
          members: entries(block.properties).map((p) => ({ kind: 'field', ...typed(p) })),
          events: own.map((e) => ({ name: e.name, type: { text: e.class || 'CustomEvent' } })),
        };
        for (const target of TARGETS) expect(() => parses(generateWrapper(declaration, target), target), `${file} ${tag}`).not.toThrow();
      }
    }
  });

  it.each(['RecordId', 'ObjectName', 'Row & RecordId', 'MapRecord & Row', 'MapStyle', 'set', 'Row & Other', 'Row', 'list', 'Row | null', 'MyBoolean', 'BigNumber | undefined', 'Lib.Row'])('refuses the name %s as the type of an attribute, with a property or without', (text) => {
    for (const target of TARGETS) for (const settable of [true, false]) {
      expect(() => entries(text, settable, target)).toThrow(`attribute "entries" of <view-sample> has the type "${text}", a name that can't be looked up here`);
    }
  });

  /** What a wrapper passes to `createElement` or `h` for the attribute `name`, and what it reports. */
  const given = (declaration, target, name, props) => {
    const { code } = transformSync(generateWrapper(declaration, target).replace(/^import .*$/gm, ''), { loader: wrapperExtension(target), format: 'cjs' });
    const module = { exports: {} };
    const errors = [];
    const draw = (_tag, attributes) => attributes;
    new Function('module', 'console', 'React', 'useRef', 'useLayoutEffect', 'h', 'defineComponent', code)(
      module, { error: (...parts) => errors.push(parts.join(' ')) }, { createElement: draw }, (current) => ({ current }), () => {}, draw, (options) => options);
    const wrapper = module.exports.default;
    const attributes = target === 'vue' ? wrapper.setup(props, { slots: {}, emit: () => {} })() : wrapper(props);
    const [key] = Object.keys(attributes).filter((k) => k.replace('^', '').toLowerCase() === name);
    return { value: attributes[key], errors };
  };
  const untyped = (field, name = 'entries') => ({ ...view, attributes: [{ name, fieldName: 'entries' }], members: field ? [{ kind: 'field', name: 'entries', ...field }] : [] });
  const LOOSE = [
    undefined, {}, { type: { text: 'string[]' }, readonly: true }, { type: { text: '{ a: string }' }, privacy: 'private' }, { type: { text: '() => void' }, readonly: true }, { type: { text: 'string' }, static: true },
    { type: { text: 'Row' } }, { type: { text: "Size | 'auto'" } }, { type: { text: '*' } }, { type: { text: 'string1' } }, { type: { text: "'a\\'' | Row | 'b'" } },
  ];

  it.each([['key', 'elementKey'], ['ref', 'elementRef']])('takes %s, which React and Vue keep for themselves, as %s', (name, prop) => {
    const members = [{ kind: 'field', name, type: { text: 'string' } }];
    for (const attributes of [[{ name: `${name}-`, fieldName: name, type: { text: 'string' } }], [{ name: `own-${name}`, fieldName: name, type: { text: 'string' } }]]) {
      for (const target of TARGETS) expect(given({ ...view, attributes, members }, target, attributes[0].name, { [prop]: 'a' })).toEqual({ value: 'a', errors: [] });
    }
    const same = { ...view, attributes: [{ name, type: { text: 'string' } }], members };
    expect(generateWrapper(same, 'react')).toContain(`"${name[0]}${name.slice(1).toUpperCase()}": ${prop} }`);
    expect(generateWrapper(same, 'vue')).toContain(`"^${name}": props.${prop},`);
    const onlyProperty = { ...view, attributes: [], members };
    expect(generateWrapper(onlyProperty, 'react')).toContain(`["${name}", ${prop}],`);
    expect(generateWrapper(onlyProperty, 'vue')).toContain(`["${name}", props.${prop}],`);
    const inherited = { ...view, attributes: [], members: [{ ...members[0], name: 'toString' }] };
    expect(generateWrapper(inherited, 'react')).toContain('["toString", toString],');
    const both = { ...view, attributes: [{ name }, { name: `element-${name}` }], members: [] };
    for (const target of TARGETS) expect(() => generateWrapper(both, target)).toThrow(`two names that become one, "${prop}"`);
  });

  it.each(LOOSE)('writes text, numbers and booleans to an attribute whose type is not known, and refuses the rest: %j', (field) => {
    for (const target of TARGETS) {
      const get = (value) => given(untyped(field), target, 'entries', { entries: value });
      for (const [value, attribute] of [['a', 'a'], ['', ''], [0, '0'], [true, ''], [false, undefined], [null, undefined], [undefined, undefined]]) {
        expect(get(value), `${target} ${value}`).toEqual({ value: attribute, errors: [] });
      }
      for (const value of [['a'], { a: 'b' }, () => {}]) {
        expect(get(value)).toEqual({ value: undefined, errors: ["<view-sample>: a list, an object or a function can't be written as the attribute entries"] });
      }
    }
    expect(generateWrapper(untyped(field), 'react')).toContain('/** attribute */ entries?: string | number | boolean | null;');
    expect(generateWrapper(untyped(field), 'vue')).toContain('entries: { type: null, required: false },');
  });

  it.each(['string | string[]', 'string | (() => void) | null', '{ a: string } | number'])('takes only what an attribute can hold of %s, where no property can be set', (text) => {
    const declaration = { ...view, attributes: [{ name: 'entries', type: { text } }], members: [{ kind: 'field', name: 'entries', readonly: true, type: { text } }] };
    expect(generateWrapper(declaration, 'react')).toContain('/** attribute */ entries?: string | number | boolean | null;');
    for (const target of TARGETS) {
      expect(given(declaration, target, 'entries', { entries: 'a' })).toEqual({ value: 'a', errors: [] });
      for (const value of [['a'], { a: 'b' }, () => {}]) expect(given(declaration, target, 'entries', { entries: value })).toEqual({ value: undefined, errors: [expect.stringContaining('entries')] });
    }
  });

  it.each(['() => void', 'Function', '(() => void) | string[] | null', '(entries: string[]) => void', '() => string[]', 'Function | null', '((a: { b: string }) => { c: string }) | undefined'])('refuses an attribute of the type %s, where no property can be set', (text) => {
    for (const target of TARGETS) {
      expect(() => generateWrapper({ ...view, attributes: [{ name: 'entries', type: { text } }], members: [] }, target)).toThrow(`has the type "${text}", which no attribute can hold`);
    }
  });

  it('is there or not in Vue for a boolean beside other types', () => {
    const declaration = { ...view, attributes: [{ name: 'entries', type: { text: 'boolean | string' } }], members: [] };
    const get = (value) => given(declaration, 'vue', 'entries', { entries: value }).value;
    expect([get(true), get(false), get('a'), get('')]).toEqual(['', null, 'a', '']);
  });

  // Four times as many names may take about four times as long, not sixteen times. The best of three tries counts, as the machine does other things too.
  it('reads a large manifest in steady time', () => {
    const time = (length) => {
      const attributes = Array.from({ length }, (_, at) => ({ name: `entry-${at}` }));
      const members = attributes.map((_, at) => ({ kind: 'field', name: `entry${at}`, type: { text: 'string' } }));
      const start = performance.now();
      for (const target of TARGETS) generateWrapper({ ...view, attributes, members }, target);
      return performance.now() - start;
    };
    const best = (length) => Math.min(...[1, 2, 3].map(() => time(length)));
    expect(best(8_000) / best(2_000)).toBeLessThan(8);
  }, 60_000);

  it.each(['unknown', 'any', '*', '{}', 'unknown | null', 'any | string'])('writes text, numbers and booleans to an attribute of the type %s, and refuses the rest', (text) => {
    for (const settable of [true, false]) for (const target of TARGETS) {
      const declaration = { ...view, attributes: [{ name: 'entries', type: { text } }], members: settable ? [{ kind: 'field', name: 'entries', type: { text } }] : [] };
      const get = (value) => given(declaration, target, 'entries', { entries: value });
      for (const [value, attribute] of [['a', 'a'], [0, '0'], [true, ''], [false, undefined]]) expect(get(value)).toEqual({ value: attribute, errors: [] });
      for (const value of [['a'], { a: 'b' }, () => {}]) expect(get(value)).toEqual({ value: undefined, errors: [expect.stringContaining('entries')] });
    }
  });

  it.each([['string // a note', 'string', 'String'], ["/* one */ 'a' | 'b' // or none", "'a' | 'b'", 'String'], ['1.5', '1.5', 'Number'], ['-1 | 0', '-1 | 0', 'Number']])(
    'inherits the plain type of a field without the notes around it: %s', (text, type, takes) => {
      expect(generateWrapper(untyped({ type: { text } }), 'react')).toContain(`/** attribute */ entries?: ${type};`);
      expect(generateWrapper(untyped({ type: { text } }), 'vue')).toContain(`entries: { type: ${takes}, required: false },`);
    });

  it('does not ask the manifest whether an attribute is loose', () => {
    for (const target of TARGETS) {
      const made = (more) => generateWrapper({ ...view, attributes: [{ name: 'entries', type: { text: 'string' }, ...more }], members: [] }, target);
      for (const loose of [true, 'true', 1, false]) expect(made({ loose })).toBe(made({}));
    }
  });

  describe('our own dropdown contract', () => {
    const block = JSON.parse(readFileSync(join(dirname(fileURLToPath(import.meta.url)), '../../../src/_data/blocks/dropdown.json'), 'utf8'));
    const typed = ({ name, type, fieldName, readonly }) => ({ name, fieldName, readonly, type: { text: type } });
    const declaration = { ...view, attributes: block.attributes.map(typed), members: block.properties.map((p) => ({ kind: 'field', ...typed(p) })) };

    it('takes the options of our own dropdown contract as text, and never sets the list', () => {
      expect(block.attributes.find(({ name }) => name === 'options').type).toBe('string');
      for (const target of TARGETS) {
        expect(given(declaration, target, 'options', { options: '@countries' })).toEqual({ value: '@countries', errors: [] });
        expect(generateWrapper(declaration, target)).not.toMatch(/"\.options"|\["options"/);
      }
    });

    it('refuses to set a list that the contract calls read-only', () => {
      const list = block.properties.find(({ name }) => name === 'options');
      expect(list).toMatchObject({ type: 'Option[]', readonly: true });
      const asList = { ...declaration, attributes: declaration.attributes.map((a) => (a.name === 'options' ? { ...a, type: { text: list.type } } : a)) };
      const settable = { ...asList, members: asList.members.map((m) => ({ ...m, readonly: undefined })) };
      for (const target of TARGETS) {
        expect(() => generateWrapper(asList, target)).toThrow('no property of that name can be set');
        expect(generateWrapper(settable, target)).toMatch(/"\.options"|\["options"/);
      }
    });
  });

  it('writes no file that can\'t be read', () => {
    expect(() => generateWrapper({ ...view, name: '3d-view' }, 'react')).toThrow('the react wrapper of <view-sample> would not be the file that is meant');
    expect(generateWrapper({ ...view, name: '3d-view' }, 'vue')).toContain("name: '3dView'");
  });

  it('writes true and false as words also where the type is not known', () => {
    for (const target of TARGETS) {
      const get = (value) => given(untyped(undefined, 'aria-busy'), target, 'aria-busy', { entries: value }).value;
      expect([get(true), get(false), get('mixed'), get(null), get(['a'])]).toEqual(['true', 'false', 'mixed', undefined, undefined]);
    }
  });

  it.each(['string', "'a' | 'b'", 'string | null', '(1 | 2)', '"a b"', "'a'\n    | 'b'", "'it\\'s' | 'a'"])('names the type of the field, %s, where it means the same in every file', (text) => {
    expect(generateWrapper(untyped({ type: { text } }), 'react')).toContain(`/** attribute */ entries?: ${text};`);
    expect(generateWrapper(untyped({ type: { text } }), 'vue')).not.toContain('$text');
  });

  it.each(['string[', 'string)', '#', "'"])('refuses the type of a field that cannot be read, where the attribute has none: %s', (text) => {
    for (const target of TARGETS) {
      expect(() => generateWrapper(untyped({ type: { text } }), target)).toThrow(`<view-sample> has a field "entries" whose type can't be read: ${JSON.stringify(text)}`);
    }
  });

  // Texts that go on after the type, with a statement that does nothing.
  it.each([
    "import('x', { with: { a: <a>(b: '</a> + `') => void } }); } added(1); interface Rest { //` } })",
    "{ [<a>b]: '</a>]: string } } added(1); interface Rest { //' }", "{ [<a>b]: '</a>]: string }) => void } added(1); interface Rest { //' }",
    'string }\nexport const added = 1;\ninterface Rest { b?: string', 'string; } added(1); interface Rest { a: string', "[`${'`'}`]; } added(1); interface Rest { a: '] // '", 'string\nadded(1)', 'string, b = added(1)',
    'Event) => void; }\nadded(1);\ninterface Rest { b?: (event: Event', 'Event); added(1); (event as Event', 'string; added(1)', '/* */ string } added(1) /*', 'string // \r} added(1)', 'string // \u2028} added(1)',
  ])('writes nothing that stands beside a type: %j', (text) => {
    const type = { text };
    const refused = (declaration, message) => expect(() => generateWrapper({ ...view, attributes: [], members: [], events: [], ...declaration }, 'react')).toThrow(message);
    // Where the attribute has no type and its field can't be set, the text is not needed at all.
    for (const how of [{}, { privacy: 'private' }, { readonly: true }]) {
      let source = '';
      try { source = generateWrapper({ ...view, attributes: [{ name: 'entries' }], members: [{ kind: 'field', name: 'entries', type, ...how }], events: [] }, 'react'); } catch (error) { expect(error.message).toContain('"entries"'); }
      expect(source).not.toContain('added');
    }
    // Vue is told a type in its own words.
    const vue = [{ attributes: [{ name: 'entries', type }] }, { members: [{ kind: 'field', name: 'entries', type }] }, { events: [{ name: 'done', type }] }];
    for (const declaration of vue) {
      let source = '';
      try { source = generateWrapper({ ...view, attributes: [], members: [], events: [], ...declaration }, 'vue'); } catch (error) { expect(error.message).toContain('"entries"'); }
      expect(source).not.toContain('added');
    }
    refused({ attributes: [{ name: 'entries', type }] }, /attribute "entries"/);
    refused({ members: [{ kind: 'field', name: 'entries', type }] }, 'the property "entries" of <view-sample> has a type that is not one TypeScript type');
    refused({ events: [{ name: 'done', type }] }, 'the event "done" of <view-sample> has a type that is not one TypeScript type');
  });

  it.each([['a line separator', '\u2028'], ['a paragraph separator', '\u2029']])('refuses a type with %s, also inside its quotes', (_, mark) => {
    const type = { text: `'a${mark}b' | 'c'` };
    for (const [declaration, named] of [
      [{ attributes: [{ name: 'entries', type }] }, 'the attribute "entries"'],
      [{ members: [{ kind: 'field', name: 'entries', type }] }, 'the property "entries"'],
      [{ events: [{ name: 'done', type }] }, 'the event "done"'],
    ]) {
      expect(() => generateWrapper({ ...view, attributes: [], members: [], events: [], ...declaration }, 'react'))
        .toThrow(`${named} of <view-sample> has a type that is not one TypeScript type`);
    }
  });

  it('writes a type without the notes around it, and a name as it is', () => {
    const source = generateWrapper({
      ...view, attributes: [], events: [{ name: 'done', type: { text: 'CustomEvent<Row> // a note' } }],
      members: [{ kind: 'field', name: 'entries', type: { text: ' string[] // the names' } }, { kind: 'field', name: 'row', type: { text: '/* one */ Row' } }],
    }, 'react');
    expect(source).toContain('/** property */ entries?: string[];\n  /** property */ row?: Row;\n  onDone?: (event: CustomEvent<Row>) => void;');
    expect(source).toContain('onDone!(event as CustomEvent<Row>);');
  });

  it('writes a text beside a read-only list of the same name as an attribute, and never sets the list', () => {
    const declaration = {
      ...view, attributes: [{ name: 'options', type: { text: 'string' } }], members: [{ kind: 'field', name: 'options', readonly: true, type: { text: 'Option[]' } }],
    };
    expect(generateWrapper(declaration, 'react')).toContain('/** attribute */ options?: string;');
    expect(generateWrapper(declaration, 'vue')).toContain('options: { type: String, required: false },');
    for (const target of TARGETS) {
      expect(given(declaration, target, 'options', { options: '@countries' })).toEqual({ value: '@countries', errors: [] });
      expect(generateWrapper(declaration, target)).not.toMatch(/"\.options"|\["options"|\/\*\* property/);
    }
  });

  it.each([{ readonly: true }, { privacy: 'private' }])('refuses a list as the type of an attribute whose field cannot be set: %j', (how) => {
    const members = [{ kind: 'field', name: 'entries', type: { text: 'string[]' }, ...how }];
    for (const target of TARGETS) {
      expect(generateWrapper({ ...view, attributes: [{ name: 'entries' }], members }, target)).not.toMatch(PROPERTY);
      const typed = { ...view, attributes: [{ name: 'entries', type: { text: 'string[]' } }], members };
      expect(() => generateWrapper(typed, target)).toThrow('no property of that name can be set');
    }
  });

  it('gives an attribute without a type the boolean of its field, so that false leaves it out', () => {
    const declaration = { ...view, attributes: [{ name: 'entries' }], members: [{ kind: 'field', name: 'entries', type: { text: 'boolean' } }] };
    const vue = generateWrapper(declaration, 'vue');
    expect(vue).toContain('entries: { type: Boolean, required: false },');
    expect(vue).toContain('"^entries": props.entries === true ? \'\' : props.entries === false ? null : props.entries,');
    const react = generateWrapper(declaration, 'react');
    expect(react).toContain('/** attribute */ entries?: boolean;');
    expect(react).toContain('"eNTRIES": entries');
  });

  it.each(['string[]', '{ min: number }', '() => void'])('sets an attribute without a type by the property of its field, which is %s', (type) => {
    const members = [{ kind: 'field', name: 'entries', type: { text: type } }];
    for (const target of TARGETS) {
      const source = generateWrapper({ ...view, attributes: [{ name: 'entries' }], members }, target);
      expect(source).toMatch(PROPERTY);
      expect(source).not.toMatch(ATTRIBUTE);
      const handler = { ...view, attributes: [{ name: 'onentries', fieldName: 'entries' }], members };
      expect(() => generateWrapper(handler, target)).toThrow('"onentries" of <view-sample> may be an event handler');
    }
  });

  it('says in the Vue wrapper which Vue a server needs', () => {
    expect(generateWrapper(view, 'vue')).toContain('Server rendering with this wrapper needs Vue 3.5.27 or later.');
  });

  it('writes other names that start with on, with a capital second letter for React', () => {
    for (const name of ['online', 'once', 'on-time', 'onTop']) {
      expect(written(name, 'react')).toContain(`"${name[0].toLowerCase()}${name.slice(1).toUpperCase()}": `);
      expect(written(name, 'vue')).toContain(`"^${name}": `);
    }
    expect(written('scroll', 'react')).toContain('"sCROLL": scroll');
  });

  it('writes true and false as words where HTML reads them so', () => {
    for (const name of ['contenteditable', 'draggable', 'spellcheck', 'writingsuggestions', 'aria-expanded', 'ARIA-Busy']) {
      expect(written(name, 'react', 'boolean', 'field')).toContain(`"${name[0].toLowerCase()}${name.slice(1).toUpperCase()}": field == null ? undefined : String(field)`);
      expect(written(name, 'vue', 'boolean', 'field')).toContain(`"^${name}": props.field == null ? null : String(props.field),`);
      expect(written(name, 'vue', 'boolean', 'field')).toContain('field: { type: Boolean, required: false, default: undefined },');
    }
    expect(written('keep-alive', 'vue', 'boolean')).toContain('keepAlive: { type: Boolean, required: false },');
  });

  it('tells Vue what a property takes', () => {
    const TAKES = { 'number[]': 'Array', '[number, number]': 'Array', '{ min: number }': 'Object', 'number | number[]': '[Array, Number]', 'string[] | object': '[Array, Object]', "'record' | 'number'": 'String', 'number | null': 'Number', '() => number': 'Function', '(() => void) | { handleEvent: () => void } | null': '[Function, Object]', 'new () => Row': 'Function', "'a' | (() => void)": '[Function, String]',
      'string | string[]': '[Array, String]', 'string | number': '[String, Number]', '1 | 2 | -3': 'Number', 'bigint | number[]': 'null', 'symbol | string[]': 'null', '10n | string[]': 'null', bigint: 'null',
      'boolean | string': '[String, Boolean]', "false | 'auto' | 0": '[String, Number, Boolean]', 'boolean | Row': 'null', 'true | false': 'Boolean', 'boolean | null': 'Boolean', 'boolean | string[]': 'null', 'boolean | (() => void)': 'null', 'Row | number[]': 'null', 'keyof Row | string[]': 'null', '{ toString(): string }[]': 'Array', '{ constructor: Function }': 'Object', boolean: 'Boolean' };
    for (const [text, takes] of Object.entries(TAKES)) expect(entries(text, true, 'vue')).toContain(`entries: { type: ${takes}${/^\w+ [|] null$/.test(text) ? ` as unknown as PropType<${text}>` : ''}, required: false${takes.endsWith(", Boolean]") ? ', default: undefined' : ''} }`);
  });
});

describe('names of a manifest are data', () => {
  const TEXTS = [
    'onclic\\x6b', 'onclic\\u006b', 'M\\x61p', 'a\\', 'a\'b', 'a"b', 'a`b${c}', 'x\'); added(1); (\'',
    'a\nb', 'a\rb', 'a\u2028b', 'a\u2029b', '</script>', '<!--a', '__proto__', 'valueInput', 'row_select',
    "'</script>' | null", 'null |', "'a' null",
  ];
  const base = () => ({ kind: 'class', name: 'ViewSample', customElement: true, tagName: 'view-sample', attributes: [], members: [], events: [] });
  const string = { text: 'string' };

  /** Makes the wrapper, runs it with stand-ins for its framework, and gives all that it hands on. */
  const run = (declaration, target, props) => {
    const source = generateWrapper(declaration, target);
    // None of these could end a line or a script of a page.
    expect(source).not.toMatch(/[\u2028\u2029]|<\/script|<!--/);
    const { code } = transformSync(source.replace(/^import .*$/gm, ''), { loader: wrapperExtension(target), format: 'cjs' });
    const seen = { errors: [], listened: [], element: {} };
    seen.element.addEventListener = (name) => seen.listened.push(name);
    seen.element.removeEventListener = () => {};
    const console = { error: (...parts) => seen.errors.push(parts) };
    const module = { exports: {} };
    let effect;
    new Function('module', 'console', 'React', 'useRef', 'useLayoutEffect', 'h', 'defineComponent', code)(
      module, console,
      { createElement: (tag, { ref, ...attributes }) => { ref.current = seen.element; Object.assign(seen, { tag, attributes: Object.entries(attributes) }); } },
      (current) => ({ current }), (callback) => { effect = callback; },
      (tag, bindings) => ({ tag, bindings }), (options) => options);
    const component = module.exports.default;
    seen.component = component.name;
    if (target === 'react') {
      component(props);
      effect();
      return seen;
    }
    const emitted = [];
    const { tag, bindings } = component.setup(props, { slots: {}, emit: (name) => emitted.push(name) })();
    bindings.onVnodeBeforeMount?.({ el: seen.element });
    for (const [key, value] of Object.entries(bindings)) {
      if (key.startsWith('onVnode') || !/^on[^a-z]/.test(key)) continue;
      // Vue's own reading of a listener's key.
      seen.listened.push(key[2] === ':' ? key.slice(3) : key.slice(2).replace(/\B([A-Z])/g, '-$1').toLowerCase());
      value({});
    }
    expect(emitted).toEqual(component.emits);
    return Object.assign(seen, { tag, attributes: Object.entries(bindings).filter(([key]) => key.startsWith('^')).map(([key, value]) => [key.slice(1), value]) });
  };

  /** Each place where a name goes into a wrapper: the manifest with the text there, what is given, and what has to come out. */
  const PLACES = {
    'the tag': (text) => [{ tagName: `view-${text}` }, {}, (seen) => [seen.tag, `view-${text}`]],
    'the tag in a report': (text) => [{ tagName: `view-${text}`, attributes: [{ name: 'entries' }] }, { entries: [] },
      (seen) => [seen.errors[0][0], `<view-${text}>: a list, an object or a function can't be written as the attribute`]],
    'an attribute': (text) => [{ attributes: [{ name: text, fieldName: 'entries', type: string }] }, { entries: 'given' },
      (seen) => [seen.attributes.map(([name, value]) => [name.toLowerCase(), value]), [[text.toLowerCase(), 'given']]]],
    'an attribute in a report': (text) => [{ attributes: [{ name: text, fieldName: 'entries' }] }, { entries: [] }, (seen) => [seen.errors[0][1], text]],
    'a field name': (text) => [{ attributes: [{ name: 'entries', fieldName: text, type: string }] }, Object.fromEntries([[text, 'given']]),
      (seen) => [seen.attributes.map(([, value]) => value), ['given']]],
    'a property': (text) => [{ members: [{ kind: 'field', name: text, type: string }] }, 'property', (seen) => [seen.element[text], 'given']],
    'the type of a property': (text) => [{ members: [{ kind: 'field', name: 'entries', type: { text } }] }, { entries: 'given' },
      (seen) => [seen.element.entries, 'given']],
    'an event': (text) => [{ events: [{ name: text }] }, 'event', (seen) => [seen.listened, [text]]],
  };

  it.each(Object.keys(PLACES).flatMap((place) => TARGETS.map((target) => [place, target])))('refuses or writes exactly what stands at %s (%s)', (place, target) => {
    for (const text of TEXTS) {
      const [part, given, compare] = PLACES[place](text);
      const declaration = { ...base(), ...part };
      let props = given;
      // The names of the props are made of the text, so they are given by what the wrapper takes.
      if (given === 'property') props = new Proxy({}, { get: () => 'given' });
      if (given === 'event') props = new Proxy({}, { get: () => () => {} });
      let seen;
      try {
        seen = run(declaration, target, props);
      } catch (error) {
        if (place === 'the type of a property') {
          expect(error.message, JSON.stringify(text)).toContain('the property "entries" of <view-sample> has a type that is not one TypeScript type');
          continue;
        }
        expect(error.message, JSON.stringify(text)).toMatch(/^genWrapper: .*(tagName|(attributes|members|events)\[0\])/);
        expect(error.message, JSON.stringify(text)).not.toContain(text);
        continue;
      }
      const [actual, expected] = compare(seen);
      expect(actual, JSON.stringify(text)).toEqual(expected);
    }
  });

  it.each(TARGETS)('makes a plain identifier of the name of a declaration, or refuses it (%s)', (target) => {
    for (const text of TEXTS) {
      let seen;
      try {
        seen = run({ ...base(), name: text }, target, {});
      } catch (error) {
        expect(error.message, JSON.stringify(text)).toContain('the name of the declaration of <view-sample>');
        expect(error.message, JSON.stringify(text)).not.toContain(text);
        continue;
      }
      expect(seen.component, JSON.stringify(text)).toMatch(/^[A-Z][A-Za-z0-9]*$/);
    }
  });

  it('names the place of an attribute of which no prop name can be made', () => {
    for (const target of TARGETS) expect(() => generateWrapper({ ...base(), attributes: [{ name: '_', type: string }] }, target)).toThrow('no prop name can be made of, at attributes[0].name');
  });

  it('refuses a property and a field that would replace a prototype', () => {
    for (const target of TARGETS) {
      expect(() => generateWrapper({ ...base(), members: [{ kind: 'field', name: '__proto__', type: string }] }, target)).toThrow('at members[0].name');
      expect(() => generateWrapper({ ...base(), attributes: [{ name: 'entries', fieldName: '__proto__', type: string }] }, target)).toThrow('at attributes[0].fieldName');
    }
  });

  it.each([undefined, 7, ['a'], ''])('refuses the name %j of a property or an event, which is no text', (name) => {
    for (const target of TARGETS) {
      expect(() => generateWrapper({ ...base(), members: [{ kind: 'field', name, type: string }] }, target)).toThrow('has a name that no wrapper can write, at members[0].name');
      expect(() => generateWrapper({ ...base(), events: [{ name }] }, target)).toThrow('has a name that no wrapper can write, at events[0].name');
    }
  });

  it.each(TARGETS)('refuses for %s the declaration name ___, which leaves no name for a component', (target) => {
    expect(() => generateWrapper({ ...base(), name: '___' }, target)).toThrow('is no name for a component');
  });

  it.each(['Map', 'Object', 'React', 'Set', 'String', '$mount'])('refuses the declaration name %s, which would hide what the React wrapper reads', (name) => {
    expect(() => generateWrapper({ ...base(), name }, 'react')).toThrow('would hide what its react wrapper itself needs');
  });

  it.each(TARGETS.flatMap((target) => ['$text', '$waits'].map((name) => [target, name])))('refuses the %s declaration name %s reserved for a module helper', (target, name) => {
    expect(() => generateWrapper({ ...base(), name, attributes: [{ name: 'label' }], members: [{ kind: 'field', name: 'entries', type: string }] }, target))
      .toThrow(`would hide what its ${target} wrapper itself needs`);
  });

  it.each(TARGETS.flatMap((target) => ['null |', "'a' null"].map((text) => [target, text])))('refuses an unreadable nullable property type for %s: %s', (target, text) => {
    expect(() => generateWrapper({ ...base(), members: [{ kind: 'field', name: 'entries', type: { text } }] }, target))
      .toThrow('has a type that is not one TypeScript type');
  });

  it.each(['click-once', 'scroll-passive', 'focus-capture'])('refuses the event %s for Vue, which would take its last word for an option', (name) => {
    const declaration = { ...base(), events: [{ name }] };
    expect(() => generateWrapper(declaration, 'vue')).toThrow('for an option of the listener, at events[0].name');
    expect(() => generateWrapper(declaration, 'react')).not.toThrow();
  });
});

describe('the final wrapper source check', () => {
  const declaration = { ...fixture, attributes: [{ name: 'label' }] };
  const assertSource = (source, target) => assertWrapperSource(source, target, fixture.tagName);

  it.each(TARGETS)('accepts generated %s source with its exact helpers', (target) => {
    expect(() => assertSource(generate(declaration, target), target)).not.toThrow();
  });

  it.each(TARGETS)('accepts generated %s source without optional helpers', (target) => {
    expect(() => assertSource(generate({ ...fixture, attributes: [], members: [] }, target), target)).not.toThrow();
  });

  it.each(TARGETS)('refuses extra statements, malformed syntax and changed $text in %s source', (target) => {
    const source = generate(declaration, target);
    for (const changed of [`${source}\nadded();`, `${source}\nif (true) { added(); }`, `${source}\nconst broken = ;`,
      source.replace("return value ? '' : undefined;", "return 'changed';")]) {
      expect(() => assertSource(changed, target)).toThrow('would not be the file that is meant');
    }
  });

  it.each([
    ['a third statement', (source) => `${source}\nconst added = 1;`],
    ['a foreign if', (source) => `${source}\nif (true) { added(); }`],
    ['a changed $waits statement', (source) => source.replace('new Set<() => void>()', 'new Set<() => void>([])')],
    ['a changed whenDefined body', (source) => source.replace('$waits.clear();', '$waits.clear(); added();')],
    ['a second $waits', (source) => `${source}\nconst $waits = new Set<() => void>();`],
    ['a repeated definition listener', (source) => {
      const file = ts.createSourceFile('wrapper.ts', source, ts.ScriptTarget.Latest);
      return `${source}\n${file.statements.find(ts.isIfStatement).getText(file)}`;
    }],
    ['a missing definition listener', (source) => {
      const file = ts.createSourceFile('wrapper.ts', source, ts.ScriptTarget.Latest);
      const statement = file.statements.find(ts.isIfStatement);
      return source.slice(0, statement.pos) + source.slice(statement.end);
    }],
    ['a second $text', (source) => {
      const file = ts.createSourceFile('wrapper.ts', source, ts.ScriptTarget.Latest);
      return `${source}\n${file.statements.find(ts.isVariableStatement).getText(file)}`;
    }],
    ['a changed $text body', (source) => source.replace("return value ? '' : undefined;", "return 'changed';")],
  ])('refuses Vue source with %s', (_, change) => {
    expect(() => assertSource(change(generate(declaration, 'vue')), 'vue')).toThrow('would not be the file that is meant');
  });
});

describe('the command that writes the wrappers', () => {
  const here = join(dirname(fileURLToPath(import.meta.url)), '..');
  /** Runs a copy of it beside a manifest with these names. It stands in `node_modules`, where git doesn't look and `typescript` is found. */
  const run = (names, look) => {
    const root = mkdtempSync(join(here, '../../node_modules/.gen-wrapper-'));
    try {
      const folder = join(root, 'scripts/gen-wrapper');
      const written = join(root, 'generated/wrappers/react');
      for (const path of [folder, written]) mkdirSync(path, { recursive: true });
      for (const file of ['cli.mjs', 'genWrapper.mjs']) copyFileSync(join(here, file), join(folder, file));
      writeFileSync(join(written, 'Before.tsx'), '');
      const declarations = names.map((name, at) => ({ kind: 'class', name: name ?? undefined, customElement: true, tagName: `view-${at}` }));
      writeFileSync(join(root, 'custom-elements.json'), JSON.stringify({ modules: [{ path: 'a.js', declarations }] }));
      const { status, stderr } = spawnSync(process.execPath, [join(folder, 'cli.mjs')], { encoding: 'utf8' });
      look({ status, stderr, files: readdirSync(written).sort() });
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  };

  it.each([['a sign that ends a text', 'Lamp\0'], ['a line end', 'Lamp\nShade'], ['a final line end', 'Lamp\n'],
    ['a final carriage return', 'Lamp\r'], ['a final Unicode line separator', 'Lamp\u2028'], ['a final Unicode paragraph separator', 'Lamp\u2029'],
    ['more signs than a disk takes', 'L'.repeat(300)],
    ['more than 80 ASCII signs', 'L'.repeat(81)], ['points alone', '..'], ...['CON', 'nul', 'Com1', 'LPT9.old', 'aux .x', 'CONIN$', 'CONOUT$', 'conin$.old', 'ConOut$ .x'].map((name) => ['the name of a Windows device', name]),
    ['supplementary-plane letters exceeding the filesystem byte limit', '\u{10400}'.repeat(80)],
    ['an ASCII prefix and too many UTF-8 bytes', `L${'\u{10400}'.repeat(79)}`],
    ['a Unicode normalization variant', 'Cafe\u0301'], ['a Unicode case-fold variant', 'Lo\u017f'], ['an expanding case-fold variant', 'L\u00df'],
  ])('stops before it removes anything where a name has %s', (_, name) => {
    run([name], ({ status, stderr, files }) => {
      expect(status).toBe(1);
      expect(stderr).toContain("the name of declaration 1 of 1, <view-0>, can't be the name of a file");
      expect(files).toEqual(['Before.tsx']);
    });
  });

  // PR #8391's operator rulings retain the conservative single-digit policy, including zero.
  it.each(['COM0', 'LPT0', 'COM1', 'LPT1', 'COM9', 'LPT9'].flatMap((name) => [
    name, `${name.toLowerCase()}.old`, `${name} .old`,
  ]))('refuses numbered device declaration %s before removing existing output', (name) => {
    run(['First', name], ({ status, stderr, files }) => {
      expect(status).toBe(1);
      expect(stderr).toContain("the name of declaration 2 of 2, <view-1>, can't be the name of a file");
      expect(files).toEqual(['Before.tsx']);
    });
  });

  it.each([['left/Shared', 'right/Shared', 'two declarations would be written to one file'], ['Shared', 'Shared', 'two declarations would be written to one file'],
    ['Shared', 'shared', 'two declarations would be written to one file'], ['Caf\u00e9', 'Cafe\u0301', "can't be the name of a file"],
    ['Los', 'Lo\u017f', "can't be the name of a file"], ['Lss', 'L\u00df', "can't be the name of a file"],
  ])('stops before it writes or removes anything where %s and %s would be one file', (first, second, message) => {
    run([first, second], ({ status, stderr, files }) => {
      expect(status).toBe(1);
      expect(stderr).toContain(message);
      if (message === 'two declarations would be written to one file') {
        expect(stderr).toContain(`${message}: "${first}" and "${second}"`);
      }
      expect(files).toEqual(['Before.tsx']);
    });
  });

  it('stops before it writes or removes anything at a declaration without a name, and says which', () => {
    run(['First', null], ({ status, stderr, files }) => {
      expect(status).toBe(1);
      expect(stderr).toContain('declaration 2 of 2, <view-1>, has no name');
      expect(files).toEqual(['Before.tsx']);
    });
  });

  it('writes a file for each name, in its own folder', () => {
    run(['First', '../../Second'], ({ status, files }) => expect([status, files]).toEqual([0, ['First.tsx', 'Second.tsx']]));
  });

  it('writes an 80-character ASCII filename at the accepted boundary', () => {
    const name = 'L'.repeat(80);
    run([name], ({ status, files }) => expect([status, files]).toEqual([0, [`${name}.tsx`]]));
  });

  it('writes names that only start with the name of a console device', () => {
    run(['CONIN$Lamp', 'CONOUT$Lamp'], ({ status, files }) => expect([status, files]).toEqual([0, ['CONIN$Lamp.tsx', 'CONOUT$Lamp.tsx']]));
  });

  it('writes COM10 and LPT10 and names extending the numbered device prefix', () => {
    run(['COM10', 'LPT10', 'COM0Lamp', 'LPT0Lamp'], ({ status, files }) => {
      expect([status, files]).toEqual([0, ['COM0Lamp.tsx', 'COM10.tsx', 'LPT0Lamp.tsx', 'LPT10.tsx']]);
    });
  });
});
