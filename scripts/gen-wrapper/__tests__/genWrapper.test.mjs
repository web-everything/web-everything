import { describe, it, expect } from 'vitest';
import { transformSync } from 'esbuild';
import {
  generateWrapper,
  customElementDeclarations,
  wrapperExtension,
  TARGETS,
} from '../genWrapper.mjs';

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
    expect(src).toContain("React.createElement('fui-combo-box'");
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
    expect(src).toContain("el.addEventListener('change', h)");
    expect(src).toContain("el.addEventListener('value-input', h)");
  });

  it('passes children through to the default slot', () => {
    expect(src).toContain('children?: React.ReactNode;');
    expect(src).toContain(', children)');
  });
});

describe('generateWrapper — Vue', () => {
  const src = generateWrapper(fixture, 'vue');

  it('renders the custom-element tag via h()', () => {
    expect(src).toContain("h(\n        'fui-combo-box'");
  });

  it('declares typed props for attributes and properties', () => {
    expect(src).toContain('label: { type: String, required: false }');
    expect(src).toContain('open: { type: Boolean, required: false }');
  });

  it('binds properties via the .prop syntax', () => {
    expect(src).toContain("'.open': props.open");
    expect(src).toContain("'.value': props.value");
  });

  it('declares and re-emits events', () => {
    expect(src).toContain("emits: ['change', 'value-input']");
    expect(src).toContain("emit('change', event)");
    expect(src).toContain("emit('value-input', event)");
  });

  it('forwards the default slot', () => {
    expect(src).toContain('slots.default ? slots.default()');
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
    new Function('module', 'React', 'useRef', 'useEffect', 'reportError', code)(module, { createElement: (_tag, { ref }) => { ref.current = element; } }, useRef, (run) => { effect = run; }, (error) => errors.push(error.message));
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

  // This looks at the code only: neither React nor Vue is installed here. That the attributes are there in `connectedCallback`,
  // and in what a server writes, is tested with both in Frontier UI, whose generator writes them in the same way.
  it('writes attributes by their own name, in a way that sets no property', () => {
    expect(generateWrapper(view, 'react')).toContain("{ ref, 'SCROLL': scrollMode, 'KEEP-ALIVE': keepAlive }");
    const vue = generateWrapper(view, 'vue');
    expect(vue).toContain("'^scroll': props.scrollMode,");
    expect(vue).toContain("'^keep-alive': props.keepAlive === true ? '' : props.keepAlive === false ? null : props.keepAlive,");
  });

  it.each([
    ['café', 'CAFé'],
    ['straße', 'STRAßE'],
    ['ﬃ-value', 'ﬃ-VALUE'],
    ['cafe\u0301', 'CAFE\u0301'],
    ['CAFÉ', 'CAFÉ'],
    ['ONÉ', 'onÉ'],
    ['onİ', 'onİ'],
    ['onK', 'onK'],
  ])('preserves non-ASCII attribute names in React: %s', (name, key) => {
    const source = generateWrapper({
      ...view, attributes: [{ name, fieldName: 'label', type: { text: 'string' } }], members: [],
    }, 'react');
    expect(source).toContain(`'${key}': label`);
    const { code } = transformSync(source.replace(/^import .*$/m, ''), { loader: 'tsx', format: 'cjs' });
    const module = { exports: {} };
    // Capture the actual generated binding without requiring React in this tooling package.
    new Function('module', 'React', 'useRef', 'useEffect', code)(module,
      { createElement: (_tag, { ref, ...attributes }) => attributes }, () => ({ current: null }), () => {});
    const bindings = module.exports.default({ label: 'supplied value' });
    expect(bindings).toEqual({ [key]: 'supplied value' });
  });

  it('preserves non-ASCII attribute names in React', () => {
    const source = generateWrapper({
      ...view, attributes: [{ name: 'café', fieldName: 'label', type: { text: 'string' } }], members: [],
    }, 'react');
    expect(source).toContain("'CAFé': label");
    const { code } = transformSync(source.replace(/^import .*$/m, ''), { loader: 'tsx', format: 'cjs' });
    const module = { exports: {} };
    const element = document.createElement('view-sample');
    // Exercise the emitted binding with an attribute writer, not a full React renderer.
    // The source assertion above is essential: happy-dom also lowercases non-ASCII letters.
    new Function('module', 'React', 'useRef', 'useEffect', code)(module,
      { createElement: (_tag, { ref, ...attributes }) => {
        Object.entries(attributes).forEach(([name, value]) => element.setAttribute(name, value));
        return element;
      } }, () => ({ current: null }), () => {});
    expect(module.exports.default({ label: 'supplied value' })).toBe(element);
    expect(element.getAttributeNames()).toEqual(['café']);
    expect(element.getAttribute('café')).toBe('supplied value');
  });

  it.each(TARGETS)('leaves out read-only properties (%s)', (target) => {
    expect(generateWrapper(view, target)).not.toContain('shownRoute');
  });

  const entries = (text, settable, target) => generateWrapper({
    ...view, attributes: [{ name: 'entries', type: { text } }], members: settable ? [{ kind: 'field', name: 'entries', type: { text } }] : [],
  }, target);
  const PROPERTY = /\["entries", entries\],|'\.entries': props\.entries,/;
  const ATTRIBUTE = /'ENTRIES': entries|'\^entries': props\.entries/;

  it.each(['string[]', 'number[]', 'boolean[]', 'Array<number>', 'readonly number[]', 'ReadonlyArray<string>', '[number, number]', '(string | number)[]', '({ a: string } | null)[]',
    '{ min: number }', 'Record<string, number>', 'object', 'Row & { min: number }', "('a' | 'b')[] | null", '{ a: string[] } | undefined',
    'Readonly<string[]>', 'Partial<{ min: number }>', 'Array.<string>', 'array', 'typeof SIZES[]', '(Row extends string ? A : B)[]', 'Object', "['a']", 'Array<string> & Row', '(() => void)[]',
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
    ['string[]', ['string\n  []', '(string)[]', '| string[]', '| null\n  | string[]', 'readonly (string)[] | undefined', 'string[/* any */]', 'string[] // the names']],
    ['Array<string> & Iterable<string>', ['Array<string>\n& Iterable<string>', 'Array<string>&Iterable<string>', 'Iterable<string>\t&\r\n  Array<string>', '& Iterable<string>\n& Array\n<string>', '(Iterable<string> & (Array<string>))']],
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
    'null | ((value: string) => number)', '(\n  value: string,\n) => number', 'function(string): number', 'abstract new () => Row'])('sets the function %s by its property, or writes its name where there is none', (text) => {
    for (const target of TARGETS) {
      expect(entries(text, true, target)).toMatch(PROPERTY);
      expect(entries(text, false, target)).toMatch(ATTRIBUTE);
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

  it.each(['string[', 'string)', '(string[]', 'Array<string', '[}', 'string[] string', '=> string[]', '(', '#', "'", '('.repeat(100_000)])('writes a text that is no type as an attribute: %.20s', (text) => {
    for (const target of TARGETS) for (const settable of [true, false]) expect(entries(text, settable, target)).toMatch(ATTRIBUTE);
  });

  it.each(["'record' | 'play'", "'object' | 'text'", "'array' | 'grid'", "'a[]' | '{'", 'RecordId', 'ObjectName', 'Row & RecordId', 'MapRecord & Row', 'MapStyle', 'set', 'string & Record<string, number>', "Record<string, 'a'>['b']", 'Row & Other', 'string | null', "Row['name']", 'number', 'Row', 'list', '',
    'typeof SIZES[number]', 'Row[keyof Row]', 'Row[number]["name"]', 'string & {}', "string & { brand: 'x' }", '`a-${string[]}`', 'Row extends string[] ? A : B', 'keyof string[]', 'string[] extends Row ? A : B', '{}'])(
    'writes %s as an attribute, with a property or without',
    (text) => {
      for (const target of TARGETS) {
        for (const settable of [true, false]) expect(entries(text, settable, target)).toMatch(ATTRIBUTE);
      }
    }
  );

  it.each(['string | string[]', 'keyof Row | string[]', 'number | [number, number]', '(string | string[]) | null', 'string | { a: string }', '(entries: string[]) => void', '() => string[]', 'Function | null', '((a: { b: string }) => { c: string }) | undefined'])(
    'sets %s by its property, or writes the text that it also takes',
    (text) => {
      for (const target of TARGETS) {
        expect(entries(text, true, target)).toMatch(PROPERTY);
        expect(entries(text, false, target)).toMatch(ATTRIBUTE);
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

  it('says in the Vue wrapper which Vue a server needs', () => {
    expect(generateWrapper(view, 'vue')).toContain('Server rendering with this wrapper needs Vue 3.5.27 or later.');
  });

  it('writes other names that start with on, in small letters for React', () => {
    for (const name of ['online', 'once', 'on-time', 'onTop']) {
      expect(written(name, 'react')).toContain(`'${name.toLowerCase()}': `);
      expect(written(name, 'vue')).toContain(`'^${name}': `);
    }
    expect(written('scroll', 'react')).toContain("'SCROLL': scroll");
  });

  it('writes true and false as words where HTML reads them so', () => {
    for (const name of ['contenteditable', 'draggable', 'spellcheck', 'writingsuggestions', 'aria-expanded', 'ARIA-Busy']) {
      expect(written(name, 'react', 'boolean', 'field')).toContain(`'${name.toUpperCase()}': field == null ? undefined : String(field)`);
      expect(written(name, 'vue', 'boolean', 'field')).toContain(`'^${name}': props.field == null ? null : String(props.field),`);
      expect(written(name, 'vue', 'boolean', 'field')).toContain('field: { type: Boolean, required: false, default: undefined },');
    }
    expect(written('keep-alive', 'vue', 'boolean')).toContain('keepAlive: { type: Boolean, required: false },');
  });

  it('tells Vue what a property takes', () => {
    const TAKES = { 'number[]': 'Array', '[number, number]': 'Array', '{ min: number }': 'Object', 'number | number[]': '[Array, Number]', 'string[] | object': '[Array, Object]', "'record' | 'number'": 'String', 'number | null': 'Number', '() => number': 'Function', '(() => void) | { handleEvent: () => void } | null': '[Function, Object]', 'new () => Row': 'Function', "'a' | (() => void)": '[Function, String]',
      'string | string[]': '[Array, String]', 'string | number': '[String, Number]', '1 | 2 | -3': 'Number', 'bigint | number[]': 'null', 'symbol | string[]': 'null', '10n | string[]': 'null', bigint: 'null',
      'boolean | string[]': 'null', 'boolean | (() => void)': 'null', 'Row | number[]': 'null', 'keyof Row | string[]': 'null', '{ toString(): string }[]': 'Array', '{ constructor: Function }': 'Object', boolean: 'Boolean' };
    for (const [text, takes] of Object.entries(TAKES)) expect(entries(text, true, 'vue')).toContain(`entries: { type: ${takes}, required: false }`);
  });
});
