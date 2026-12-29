/**
 * Behavioral conformance vectors for the Button block. Steps and keys: `plain-parts-harness-contract.md`.
 */
import type { ConformanceVector, ConformanceVectorSuite } from './schema.js';

const contract = '@webeverything/button';
type Attributes = Record<string, string>;
const render = (attributes: Attributes, children?: ReadonlyArray<Attributes>) =>
  (children ? { do: 'render', attributes, children } : { do: 'render', attributes });
const set = (attributes: Attributes) => ({ do: 'set', attributes });
const setProperties = (properties: Record<string, unknown>) => ({ do: 'set', properties });
const press = (key: 'click' | 'Enter' | 'Space') => ({ do: 'activate', with: key });
const panel = { do: 'page', id: 'panel', text: 'The panel' };
/** The roles that a press works on. */
const pressed = ['link', 'button', 'menuitem', 'switch', 'tab', 'checkbox', 'radio', 'option'];
/** What a refused address leaves: none of these roles, the words as text, and a press that opens nothing. */
const refused = { noRoles: pressed, text: ['Docs'], partWords: true, followed: [] };

/** One case: every key of `expect` is read, and lists and objects are compared by their contents. */
const vector = (id: string, steps: ConformanceVector['steps'], expect: Record<string, unknown>): ConformanceVector => {
  const lists = Object.keys(expect).filter((key) => typeof expect[key] === 'object' && expect[key] !== null);
  return {
    id: `button/${id}`,
    contract,
    steps,
    expect: lists.length ? { ...expect, matchers: Object.fromEntries(lists.map((key) => [key, 'deep-equal'])) } : expect,
    observeVia: Object.keys(expect),
  };
};

export const buttonSuite: ConformanceVectorSuite = {
  standard: 'button',
  contract,
  vectors: [
    vector('kind/plain-is-a-button', [render({ label: 'Save' })],
      { role: 'button', name: 'Save', text: ['Save'], nativeType: 'button', pressedState: null, expandedState: null }),
    vector('kind/own-type-is-kept', [render({ label: 'Send', type: 'submit' })],
      { nativeType: 'submit' }),
    vector('kind/address-makes-a-link', [render({ label: 'Docs', href: 'https://example.com/docs' })],
      { role: 'link', noRole: 'button', name: 'Docs', linkTo: 'https://example.com/docs' }),
    vector('kind/link-is-no-switch',
      [panel, render({ label: 'Docs', href: 'https://example.com/docs', pressed: 'true', controls: 'panel' }), press('click')],
      { role: 'link', pressedState: null, expandedState: null, controlsId: null, told: [] }),
    vector('kind/link-shows-and-hides-nothing',
      [panel, render({ label: 'Docs', href: 'https://example.com/docs', controls: 'panel', open: 'true' }), press('click')],
      { role: 'link', expandedState: null, told: [] }),
    vector('name/from-the-content', [render({}, [{ text: 'Save changes' }])],
      { name: 'Save changes', text: ['Save changes'] }),
    vector('name/longer-aria-label-is-kept', [render({ label: 'Save', 'aria-label': 'Save the report' })],
      { name: 'Save the report', text: ['Save'] }),
    vector('name/other-aria-label-is-not-used', [render({ label: 'Save', 'aria-label': 'Store the report' })],
      { name: 'Save', text: ['Save'] }),
    vector('empty/no-words-draws-nothing', [render({ label: '   ' })],
      { drawn: false, anyRole: null }),
    vector('empty/words-that-come-later-are-drawn', [render({}), set({ label: 'Save' })],
      { drawn: true, role: 'button', name: 'Save' }),
    vector('empty/words-that-go-take-the-button', [render({ label: 'Save' }), set({ label: '' })],
      { drawn: false, anyRole: null }),
    vector('empty/nothing-to-press-without-a-name', [render({ pressed: 'false' }), press('click')],
      { drawn: false, told: [] }),
    vector('empty/nothing-to-press-when-the-name-goes',
      [render({ label: 'Mute', pressed: 'false' }), press('click'), set({ label: '' }), press('click')],
      { drawn: false, told: [{ on: true }] }),
    vector('icon/markup-is-shown-as-text', [render({ label: 'Open', icon: '<img src=x>' })],
      { text: ['<img src=x>', 'Open'], noElement: ['img'], nameLacks: ['<img'] }),
    vector('icon/drawing-is-hidden', [render({ 'aria-label': 'Toggle navigation' }, [{ element: 'svg' }])],
      { drawingHidden: true, name: 'Toggle navigation' }),
    vector('icon/variant-shows-the-icon-alone', [render({ label: 'Open the menu', icon: '☰', variant: 'icon' })],
      { name: 'Open the menu', text: ['☰'], noText: ['Open the menu'] }),
    vector('switch/press-turns-it-over', [render({ label: 'Mute', pressed: 'false' }), press('click')],
      { pressedState: true, name: 'Mute', told: [{ on: true }], stateWhenTold: [true] }),
    vector('switch/second-press-turns-it-off',
      [render({ label: 'Mute', pressed: 'false' }), press('click'), press('click')],
      { pressedState: false, told: [{ on: true }, { on: false }], stateWhenTold: [true, false] }),
    vector('switch/plain-button-reads-null', [render({ label: 'Mute' })],
      { pressedState: null, pressedProperty: null }),
    vector('switch/null-ends-the-switch',
      [render({ label: 'Mute', pressed: 'true' }), setProperties({ pressed: null })],
      { role: 'button', pressedState: null, pressedProperty: null, told: [] }),
    vector('switch/property-makes-a-switch',
      [render({ label: 'Mute' }), setProperties({ pressed: true })],
      { pressedState: true, pressedProperty: true, told: [] }),
    vector('switch/false-as-a-property-keeps-the-switch',
      [render({ label: 'Mute', pressed: 'true' }), setProperties({ pressed: false })],
      { pressedState: false, pressedProperty: false, told: [] }),
    vector('switch/open-makes-no-switch', [render({ label: 'Mute' }), setProperties({ open: false }), press('click')],
      { pressedState: null, expandedState: null, pressedProperty: null, told: [] }),
    vector('switch/open-true-makes-no-switch', [render({ label: 'Mute' }), setProperties({ open: true }), press('click')],
      { pressedState: null, expandedState: null, pressedProperty: null, told: [] }),
    vector('controls/press-shows-and-hides', [panel, render({ label: 'Filters', controls: 'panel' }), press('click')],
      { expandedState: true, pressedState: null, controlsId: 'panel', told: [{ open: true }], stateWhenTold: [true], pageUntouched: true }),
    vector('controls/second-press-closes',
      [panel, render({ label: 'Filters', controls: 'panel' }), press('click'), press('click')],
      { expandedState: false, told: [{ open: true }, { open: false }], stateWhenTold: [true, false] }),
    vector('controls/pressed-is-not-used',
      [panel, render({ label: 'Filters', controls: 'panel', pressed: 'true' }), press('click')],
      { pressedState: null, expandedState: true, told: [{ open: true }] }),
    vector('state/pressed-set-by-the-page', [render({ label: 'Mute', pressed: 'false' }), set({ pressed: 'true' })],
      { pressedState: true, told: [] }),
    vector('state/open-set-by-the-page', [panel, render({ label: 'Filters', controls: 'panel' }), set({ open: 'true' })],
      { expandedState: true, told: [] }),
    vector('state/open-as-a-property', [panel, render({ label: 'Filters', controls: 'panel' }), setProperties({ open: true })],
      { expandedState: true, told: [] }),
    vector('state/open-false-as-a-property',
      [panel, render({ label: 'Filters', controls: 'panel', open: 'true' }), setProperties({ open: false })],
      { expandedState: false, told: [] }),
    vector('address/javascript-is-refused', [render({ label: 'Docs', href: 'javascript:alert(1)' }), press('click')],
      refused),
    vector('address/disguised-javascript-is-refused', [render({ label: 'Docs', href: ' Java\tScript:alert(1)' }), press('click')],
      refused),
    vector('address/data-is-refused', [render({ label: 'Docs', href: 'data:text/html,hello' }), press('click')],
      refused),
    vector('address/vbscript-is-refused', [render({ label: 'Docs', href: 'vbscript:msgbox(1)' }), press('click')],
      refused),
    vector('address/unknown-scheme-is-refused', [render({ label: 'Docs', href: 'notes:start' }), press('click')],
      refused),
    vector('address/set-later-is-checked-too',
      [render({ label: 'Docs', href: 'https://example.com/docs' }), press('click'), set({ href: 'javascript:alert(1)' }),
        press('click')],
      { ...refused, followed: ['https://example.com/docs'] }),
    vector('address/tel-is-allowed', [render({ label: 'Call', href: 'tel:+15551230100' })],
      { role: 'link', linkTo: 'tel:+15551230100' }),
    vector('address/relative-is-allowed', [render({ label: 'Docs', href: '../docs' })],
      { role: 'link', linkTo: '../docs' }),
    vector('address/mailto-is-allowed', [render({ label: 'Write', href: 'mailto:team@example.com' })],
      { role: 'link', linkTo: 'mailto:team@example.com' }),
    vector('press/enter-counts-once', [render({ label: 'Save' }), press('Enter')],
      { clicks: 1, told: [] }),
    vector('press/space-counts-once', [render({ label: 'Mute', pressed: 'false' }), press('Space')],
      { clicks: 1, pressedState: true, told: [{ on: true }] }),
    vector('press/link-takes-enter-only',
      [render({ label: 'Docs', href: 'https://example.com/docs' }), press('Enter'), press('Space')],
      { clicks: 1, followed: ['https://example.com/docs'] }),
    vector('native/attributes-reach-the-element',
      [render({ label: 'Send', name: 'action', value: 'send', form: 'report' })],
      { nativeAttributes: { name: 'action', value: 'send', form: 'report' } }),
    vector('native/disabled-tells-nothing', [render({ label: 'Mute', pressed: 'false', disabled: '' }), press('click')],
      { clicks: 0, told: [], pressedState: false }),
  ],
};
