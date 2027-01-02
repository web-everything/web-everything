import { describe, it, expect } from 'vitest';
import { cemModules } from '../gen-cem.mjs';
import { loadBlocks } from '../lib/blocks-loader.cjs';

const coordinator = {
  id: 'pair', name: 'Pair', summary: 'Couples two regions.', type: 'Behavior',
  implementedBy: 'pkg/pair.ts', exports: ['PairBehavior', 'registerPair'],
  attributes: ['for'], events: { 'panel-change': {} },
};
const names = (module) => module.declarations.map((d) => d.name);

describe('gen:cem', () => {
  it('keeps the main class of a block that also has an element', () => {
    const [own] = cemModules({ ...coordinator, tagName: [{ tag: 'x-panel', class: 'PanelElement' }] });
    expect(names(own)).toEqual(['PairBehavior', 'PanelElement']);
    const [main, element] = own.declarations;
    expect(main).toMatchObject({ description: 'Couples two regions.', 'x-webeverything': { blockType: 'Behavior' } });
    expect(main.customElement).toBeUndefined();
    expect(element).toMatchObject({ customElement: true, tagName: 'x-panel', attributes: [{ name: 'for' }], events: [{ name: 'panel-change' }] });
    expect(element.description).toBeUndefined();
  });

  it('puts an element that comes from another module there, with its export', () => {
    const [own, other, ...rest] = cemModules({
      ...coordinator, tagName: [{ tag: 'x-panel', class: 'PanelElement', implementedBy: 'pkg/panel.ts' }],
    });
    expect(rest).toEqual([]);
    expect(names(own)).toEqual(['PairBehavior']);
    expect(other).toMatchObject({ path: 'pkg/panel.ts', declarations: [{ name: 'PanelElement', tagName: 'x-panel' }] });
    expect(other.exports).toEqual([{ kind: 'js', name: 'PanelElement', declaration: { name: 'PanelElement', module: 'pkg/panel.ts' } }]);
  });

  it('writes one declaration for a block whose main export is the element', () => {
    const modules = cemModules({ ...coordinator, tagName: 'x-pair' });
    expect(modules).toHaveLength(1);
    expect(modules[0].declarations).toHaveLength(1);
    expect(modules[0].declarations[0]).toMatchObject({ name: 'PairBehavior', tagName: 'x-pair', description: 'Couples two regions.' });
  });

  it('names every event, and takes a remark among them for no event', () => {
    const events = (value) => cemModules({ ...coordinator, events: value })[0].declarations[0].events?.map((e) => e.name);
    expect(events(['opened', { name: 'closed' }])).toEqual(['opened', 'closed']);
    expect(events({ opened: { class: 'OpenedEvent' }, rationale: 'Why it is so.' })).toEqual(['opened']);
  });

  it('gives each element of a block what the block says is on it', () => {
    const [{ declarations }] = cemModules({
      id: 'rows', name: 'Rows', type: 'Component', exports: ['RowsElement', 'RowElement'],
      tagName: [{ tag: 'x-rows', class: 'RowsElement' }, { tag: 'x-row', class: 'RowElement' }],
      attributes: ['label', { name: 'note', on: ['x-rows', 'x-row'] }, { name: 'route', on: ['template'] }],
      properties: [{ name: 'link', on: ['x-row'] }, { name: 'reload', kind: 'method', type: '() => void', on: ['x-row'] }],
      events: { more: { on: ['x-row'] } }, slots: [{ name: '', on: ['x-rows'] }],
    });
    const has = (d) => [d.attributes, d.members, d.events, d.slots].map((list) => list?.map((e) => e.name));
    expect(has(declarations[0])).toEqual([['label', 'note'], undefined, undefined, ['']]);
    expect(has(declarations[1])).toEqual([['note'], ['link', 'reload'], ['more'], undefined]);
    expect(declarations[1].members.map((m) => [m.kind, m.type])).toEqual([['field', undefined], ['method', undefined]]);
  });

  it('knows for every block with several elements where each entry is, and every type is one of TypeScript', () => {
    let several = 0;
    for (const block of loadBlocks()) {
      const list = (value) => (Array.isArray(value) ? value : Object.values(value || {}));
      const tags = Array.isArray(block.tagName) ? block.tagName.map((t) => t.tag ?? t) : [];
      for (const p of list(block.properties)) expect(['array', 'function'], `${block.id}.${p.name}`).not.toContain(p.type);
      if (tags.length < 2) continue;
      several += 1;
      for (const e of ['attributes', 'properties', 'slots', 'events'].flatMap((kind) => list(block[kind]))) {
        expect(e.on?.length, `${block.id}: ${e.name ?? e.description}`).toBeGreaterThan(0);
        for (const tag of e.on) expect([...tags, 'template', 'a'], `${block.id}: ${e.name}`).toContain(tag);
        for (const [tag] of (e.description || '').matchAll(/(?<=\bOn <?)we-[a-z-]+/g)) expect(e.on, `${block.id}: ${e.name}`).toContain(tag);
      }
    }
    expect(several).toBeGreaterThan(0);
  });

  it('declares a class that is no element for the properties that name it', () => {
    const [module] = cemModules({
      id: 'nav', name: 'Nav', exports: ['NavElement', 'LinkBehavior'], tagName: [{ tag: 'x-nav', class: 'NavElement' }],
      properties: [{ name: 'here', on: ['a'], class: 'LinkBehavior', readonly: true }],
    });
    expect(names(module).sort()).toEqual(['LinkBehavior', 'NavElement']);
    const [nav, behavior] = ['NavElement', 'LinkBehavior'].map((name) => module.declarations.find((d) => d.name === name));
    expect(nav.members).toBeUndefined();
    expect(behavior.members).toMatchObject([{ kind: 'field', name: 'here', readonly: true }]);
    expect(behavior.customElement).toBeUndefined();
    const router = loadBlocks().find((block) => block.id === 'router');
    const link = cemModules(router, {}).flatMap((m) => m.declarations).find((d) => d.name === 'RouteLinkBehavior');
    expect(link.members.map((m) => m.name)).toContain('isActive');
  });

  it('writes no module and no export for a block that is a stylesheet alone', () => {
    expect(cemModules({ id: 'lay', name: 'Lay', implementedBy: 'pkg/lay.css', attributes: ['data-lay'] })).toEqual([]);
    const arrange = loadBlocks().find((block) => block.id === 'arrange');
    expect(arrange.implementedBy).toMatch(/\.css$/);
    expect(cemModules(arrange, {})).toEqual([]);
  });

  it('asks for the token groups of a block that names component tokens', () => {
    const block = { ...coordinator, componentTokens: 'card' };
    expect(() => cemModules(block)).toThrow('pair names component tokens');
    const [{ declarations: [main] }] = cemModules(block, { card: [{ name: '--card-gap', type: 'dimension', resolved: '1rem' }] });
    expect(main.cssProperties.map((c) => c.name)).toEqual(['--card-gap']);
  });

  it('says which properties can only be read, and only of those', () => {
    const [{ declarations: [main] }] = cemModules({
      ...coordinator, properties: [{ name: 'route', readonly: true }, { name: 'open' }],
    });
    expect(main.members.map((m) => [m.name, m.readonly])).toEqual([['route', true], ['open', undefined]]);
  });

  it('refuses a `readonly` that is no boolean, and prints neither it nor the name beside it', () => {
    // Made-up values.
    for (const readonly of ['false', "made_up_name='made up secret with blanks'", 'made_up_name=first-line\nmade-up-second-line', 'made-up-value-cut-sho', 0, null]) {
      for (const name of ['route', 'made-up name\nof two lines', undefined]) {
        // Also for a property of another tag or of a class that is no element.
        for (const more of [{}, { on: ['a'] }, { class: 'LinkBehavior' }]) {
          let said = '';
          try { cemModules({ ...coordinator, properties: [{ name: 'open', readonly: true }, { name, readonly, ...more }] }); } catch (error) { said = error.message; }
          expect(said).toBe('properties, entry 2 of 2: readonly must be true or false');
        }
      }
    }
  });

  it('says which names the reader changes too, and only of those', () => {
    const mark = { 'x-webeverything': { changedByUse: true } };
    const [{ declarations: [main] }] = cemModules({
      ...coordinator, attributes: [{ name: 'open', changedByUse: true }, { name: 'label' }], properties: [{ name: 'open', changedByUse: true }, { name: 'label' }],
    });
    expect(main.attributes).toEqual([{ name: 'open', ...mark }, { name: 'label' }]);
    expect(main.members.map(({ name, 'x-webeverything': extra }) => [name, extra])).toEqual([['open', mark['x-webeverything']], ['label', undefined]]);
  });

  it('marks a name that the reader changes on the property, and on its attribute unless that only gives the start, and never one that can only be read', () => {
    const marked = [];
    for (const block of loadBlocks()) {
      const [attributes, properties] = ['attributes', 'properties'].map((kind) => (Array.isArray(block[kind]) ? block[kind] : []));
      for (const p of properties.filter((one) => one.changedByUse)) {
        marked.push(`${block.id}.${p.name}`);
        expect([p.readonly, p.kind], `${block.id}.${p.name}`).toEqual([undefined, undefined]);
      }
      for (const a of attributes) {
        const pair = properties.filter((one) => one.name === (a.fieldName ?? a.name));
        // One block can describe several tags: the property then stands once for each.
        for (const p of pair) expect(p.changedByUse, `${block.id}.${a.name}`).toBe(pair[0].changedByUse);
        const start = /\bstarts? with\b|\bat the start\b/.test(a.description ?? '');
        if (pair.length) expect(a.changedByUse, `${block.id}.${a.name}`).toBe(start ? undefined : pair[0].changedByUse);
      }
    }
    expect([...new Set(marked)].sort()).toEqual([
      'autocomplete.value', 'button.open', 'button.pressed', 'checkbox.checked', 'checkbox.indeterminate', 'dialog.open',
      'disclosure.open', 'drawer.open', 'dropdown.value', 'file-field.value', 'input-family.selectionEnd',
      'input-family.selectionStart', 'input-family.value', 'menu.open', 'popover.open', 'radio-group.value',
      'record-plan.opened', 'segmented-control.value', 'slider.value', 'stepper.step', 'temporal.value',
      'toggle-switch.checked', 'view-switcher.open',
    ]);
  });

  it('agrees with the text of every block about what can only be read', () => {
    const marked = [];
    for (const block of loadBlocks()) {
      for (const p of Array.isArray(block.properties) ? block.properties : []) {
        expect(p.readonly === true, `${block.id}.${p.name}`).toBe(/\bread-only\b/i.test(p.description || ''));
        if (p.readonly) marked.push(`${block.id}.${p.name}`);
      }
    }
    expect(marked).toEqual(expect.arrayContaining(['dropdown.options', 'router.currentRoute', 'autocomplete.validity']));
  });

  it('declares the first export of every block, and each tag once', () => {
    const tags = [];
    for (const block of loadBlocks()) {
      const modules = cemModules(block, {});
      if (block.exports?.length) expect(names(modules[0]), block.id).toContain(block.exports[0]);
      for (const d of modules.flatMap((m) => m.declarations)) {
        if (d.tagName) tags.push(d.tagName);
        for (const e of d.events || []) expect(e.name, block.id).toMatch(/^[a-z][a-z:-]*$/);
      }
    }
    expect(tags).toContain('we-detail-panel');
    expect(new Set(tags).size).toBe(tags.length);
  });
});
