/** A small model of the button on a page without a browser, and the faulty samples of the harness contract. */
import type { ConformanceVector } from '../schema.js';

export const samples = [
  'gives a plain button no type',
  'writes button over the type the page gave',
  'keeps only the origin of a web address',
  'puts a button inside the link',
  'makes a link with pressed a switch',
  'takes no name from the content',
  'ignores aria-label where words show',
  'takes any aria-label',
  'draws a button named by spaces',
  'never draws a button that began with no words',
  'keeps the last words when they go',
  'reads the icon as markup',
  'puts a text icon in the name',
  'leaves a drawing open to assistive technology',
  'shows the label beside an icon that stands alone',
  'renames a switch when it is pressed',
  'tells the page of a switch before turning it over',
  'reads false where it is no switch',
  'stays a switch when the page sets null',
  'takes no pressed that is set as a property',
  'adds aria-pressed to a control that shows and hides',
  'sends an event that can be cancelled when it shows or hides',
  'hides the element it names',
  'names no element with aria-controls',
  'tells the page when it sets pressed',
  'tells the page when it sets open',
  'stays closed when the page sets open',
  'allows a javascript address',
  'finds javascript only where it is written plainly',
  'allows a data address',
  'refuses a mailto address',
  'counts Enter twice on a button',
  'does not turn a switch over with Space',
  'counts Space on a link',
  'keeps name, value and form on the tag',
  'tells the page of a press on a disabled button',
] as const;
export type Sample = (typeof samples)[number];

type Attributes = Record<string, string>;
interface Step {
  do: string;
  with?: 'click' | 'Enter' | 'Space';
  attributes?: Attributes;
  properties?: { pressed?: boolean | null };
  children?: ReadonlyArray<{ element?: string; text?: string }>;
}

const NOT_ALLOWED = 'This link is not allowed.';
const ALLOWED = ['http:', 'https:', 'mailto:', 'tel:'];

/** Exact witness inputs keep deliberately faulty samples out of the URL validator. */
const ADDRESS_FAULTS: Partial<Record<Sample, { address: string; kind: 'link' | 'refused' }>> = {
  'allows a javascript address': { address: 'javascript:alert(1)', kind: 'link' },
  'finds javascript only where it is written plainly': { address: ' Java\tScript:alert(1)', kind: 'link' },
  'allows a data address': { address: 'data:text/html,hello', kind: 'link' },
  'refuses a mailto address': { address: 'mailto:team@example.com', kind: 'refused' },
};

/** Runs a case on the model and reads what its `observeVia` asks for. */
export function observe(v: ConformanceVector, fault?: Sample): Record<string, unknown> {
  const steps = v.steps as unknown as Step[];
  let attributes: Attributes = {};
  let content = '';
  let drawing = false;
  let built = false;
  let beganEmpty = false;
  let lastWords = '';
  let pressed: boolean | null = null;
  let open: boolean | null = null;
  let touched = false;
  let wasSet = false;
  let clicks = 0;
  const told: Record<string, unknown>[] = [];
  const stateWhenTold: (boolean | null)[] = [];

  const words = (): string => {
    let own = (attributes.label ?? '') || content;
    if (fault === 'takes no name from the content') own = attributes.label ?? '';
    if (fault !== 'draws a button named by spaces') own = own.trim();
    if (!own && fault === 'keeps the last words when they go') own = lastWords;
    return own;
  };
  const longer = (): string => (attributes['aria-label'] ?? '').trim();
  const drawn = (): boolean => !(beganEmpty && fault === 'never draws a button that began with no words') && !!(words() || longer());

  const kind = (): 'button' | 'link' | 'refused' => {
    if (attributes.href === undefined) return 'button';
    const witness = fault === undefined ? undefined : ADDRESS_FAULTS[fault];
    if (witness !== undefined && attributes.href === witness.address) return witness.kind;
    const { protocol } = new URL(attributes.href, 'https://page.example/here');
    return ALLOWED.includes(protocol) ? 'link' : 'refused';
  };

  const readState = (): void => {
    const set = (name: string) => attributes[name] !== undefined && attributes[name] !== 'false';
    const isButton = kind() === 'button';
    const controls = isButton && attributes.controls !== undefined;
    open = controls ? set('open') : null;
    pressed = isButton && !controls && attributes.pressed !== undefined ? set('pressed') : null;
    if (controls && fault === 'adds aria-pressed to a control that shows and hides') pressed = false;
    if (fault === 'makes a link with pressed a switch' && kind() === 'link' && attributes.pressed !== undefined) pressed = set('pressed');
  };

  const tell = (detail: Record<string, unknown>, state: boolean | null): void => {
    told.push(detail);
    stateWhenTold.push(state);
  };

  const activate = (how: 'click' | 'Enter' | 'Space'): void => {
    if (!drawn() || kind() === 'refused') return;
    if (attributes.disabled !== undefined) {
      if (fault === 'tells the page of a press on a disabled button') tell({ on: !pressed }, pressed);
      return;
    }
    if (how === 'Space' && kind() === 'link' && fault !== 'counts Space on a link') return;
    clicks += how === 'Enter' && kind() === 'button' && fault === 'counts Enter twice on a button' ? 2 : 1;
    if (open !== null) {
      open = !open;
      if (fault === 'hides the element it names') touched = true;
      tell(fault === 'sends an event that can be cancelled when it shows or hides' ? { open, cancelable: true } : { open }, open);
    } else if (pressed !== null && kind() === 'button') {
      if (how === 'Space' && fault === 'does not turn a switch over with Space') return;
      const before = pressed;
      pressed = !pressed;
      tell({ on: pressed }, fault === 'tells the page of a switch before turning it over' ? before : pressed);
    }
  };

  for (const step of steps) {
    if (step.do === 'render') {
      attributes = { ...step.attributes };
      content = (step.children ?? []).map((child) => (child.element ? '' : child.text ?? '')).join('');
      drawing = (step.children ?? []).some((child) => child.element === 'svg');
      built = true;
      beganEmpty = !(words() || longer());
      lastWords = words();
      readState();
    } else if (step.do === 'set' && step.properties) {
      const { pressed: value } = step.properties;
      if (value !== null) {
        if (fault !== 'takes no pressed that is set as a property') attributes = { ...attributes, pressed: String(value) };
      } else if (fault === 'stays a switch when the page sets null') attributes = { ...attributes, pressed: 'false' };
      else delete attributes.pressed;
      wasSet = true;
      readState();
    } else if (step.do === 'set') {
      attributes = { ...attributes, ...step.attributes };
      readState();
      if (step.attributes!.open !== undefined && fault === 'stays closed when the page sets open') open = false;
      if (step.attributes!.pressed !== undefined && fault === 'tells the page when it sets pressed') tell({ on: !!pressed }, pressed);
      if (step.attributes!.open !== undefined && fault === 'tells the page when it sets open') tell({ open: !!open }, open);
    } else if (step.do === 'activate') {
      activate(step.with!);
    }
  }
  if (!built) return {};

  const seen = drawn();
  const element = seen && kind() !== 'refused' ? kind() : null;
  const role = element;
  const iconAlone = attributes.variant === 'icon' && (attributes.icon !== undefined || drawing);
  const shown = iconAlone && fault !== 'shows the label beside an icon that stands alone' ? '' : words();
  const name = ((): string | null => {
    if (!element) return null;
    const visible = iconAlone ? '' : words();
    const given = longer();
    const changed = fault === 'renames a switch when it is pressed' && pressed === true ? ' (on)' : '';
    if (!visible) return (given || words()) + changed;
    const starts = given.startsWith(visible) || fault === 'takes any aria-label';
    return (given && starts && fault !== 'ignores aria-label where words show' ? given : visible) + changed;
  })();
  const markup = fault === 'reads the icon as markup' && (attributes.icon ?? '').includes('<');
  const icon = markup ? '' : attributes.icon ?? '';
  const refusal = seen && kind() === 'refused' ? NOT_ALLOWED : '';
  const visibleText = seen ? [icon, shown, refusal].filter(Boolean).join(' ') : '';

  const linkTo = (): string | null => {
    if (element !== 'link') return null;
    if (fault === 'keeps only the origin of a web address' && attributes.href.startsWith('http')) return new URL(attributes.href).origin;
    return attributes.href;
  };
  const nativeType = (): string | null => {
    if (element !== 'button') return null;
    if (fault === 'writes button over the type the page gave') return 'button';
    if (attributes.type === undefined) return fault === 'gives a plain button no type' ? 'submit' : 'button';
    return attributes.type;
  };

  const read = (key: string, expected: unknown): unknown => {
    const list = expected as string[];
    switch (key) {
      case 'text': return list.filter((entry) => visibleText.includes(entry));
      case 'noText': return list.filter((entry) => !visibleText.includes(entry));
      case 'nameLacks': return list.filter((entry) => !((fault === 'puts a text icon in the name' ? `${icon} ${name}` : name ?? '')).includes(entry));
      case 'noElement': return list.filter((entry) => !(markup && seen && (attributes.icon ?? '').includes(`<${entry}`)));
      case 'role': return role === expected ? role : null;
      case 'noRole': return role === expected || fault === 'puts a button inside the link' ? null : expected;
      case 'anyRole': return role;
      case 'name': return name;
      case 'drawn': return seen;
      case 'partWords': return visibleText.replace(words(), '').trim() !== '';
      case 'nativeType': return nativeType();
      case 'linkTo': return linkTo();
      case 'pressedState': return element ? pressed : null;
      case 'pressedProperty': return fault === 'reads false where it is no switch' && !wasSet ? pressed ?? false : pressed;
      case 'expandedState': return element ? open : null;
      case 'controlsId': return open !== null && fault !== 'names no element with aria-controls' ? attributes.controls : null;
      case 'told': return told;
      case 'stateWhenTold': return stateWhenTold;
      case 'clicks': return clicks;
      case 'pageUntouched': return !touched;
      case 'drawingHidden': return drawing && fault !== 'leaves a drawing open to assistive technology';
      case 'nativeAttributes': return Object.fromEntries(Object.keys(expected as object)
        .map((one) => [one, fault === 'keeps name, value and form on the tag' ? null : attributes[one] ?? null]));
      default: return undefined;
    }
  };
  return Object.fromEntries(v.observeVia.map((key) => [key, read(key, (v.expect as Record<string, unknown>)[key])]));
}
