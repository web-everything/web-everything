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

  it('says which properties can only be read, and only of those', () => {
    const [{ declarations: [main] }] = cemModules({
      ...coordinator, properties: [{ name: 'route', readonly: true }, { name: 'open' }],
    });
    expect(main.members.map((m) => [m.name, m.readonly])).toEqual([['route', true], ['open', undefined]]);
  });

  it('agrees with the text of every block about what can only be read', () => {
    const marked = [];
    for (const block of loadBlocks()) {
      for (const p of Array.isArray(block.properties) ? block.properties : []) {
        expect(p.readonly === true, `${block.id}.${p.name}`).toBe(/\bread-only\b/i.test(p.description || ''));
        if (p.readonly) marked.push(`${block.id}.${p.name}`);
      }
    }
    expect(marked).toEqual(expect.arrayContaining(['dropdown.options', 'router.currentRoute', 'autocomplete.selectedOption']));
  });

  it('declares the first export of every block, and each tag once', () => {
    const tags = [];
    for (const block of loadBlocks()) {
      const modules = cemModules(block);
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
