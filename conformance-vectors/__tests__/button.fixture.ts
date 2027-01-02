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
  'lets a link with open show and hide',
  'tells the page of a press while it draws nothing',
  'turns a switch on but never off',
  'keeps the property pressed as the page set it',
  'ends the switch when the page sets false',
  'makes a switch of a button that gets open',
  'opens but never closes',
  'takes pressed before controls',
  'takes no open that is set as a property',
  'takes false for open as true when it is set as a property',
  'refuses only javascript and data',
  'checks only the first address',
  'refuses a tel address',
  'refuses a relative address',
  'keeps a handler that opens a refused address',
  'draws a button where the address is refused',
  'makes a switch of a button that gets open true',
  'gives a refused address the role menuitem',
  'gives a refused address the role switch',
  'gives a refused address the role tab',
  'gives a refused address the role checkbox',
  'gives a refused address the role radio',
  'gives a refused address the role option',
  'takes an aria-label that only holds the words',
  'draws a button for an icon with no name',
  'draws a button for a drawing with no name',
  'starts every switch off',
  'starts every control closed',
  'says nothing of a closed control until it is pressed',
  'counts a click twice on a plain button',
  'sets the property pressed only after it has told the page',
  'sets the property open only after it has told the page',
] as const;
export type Sample = (typeof samples)[number];

type Attributes = Record<string, string>;
interface Step {
  do: string;
  with?: 'click' | 'Enter' | 'Space';
  attributes?: Attributes;
  properties?: { pressed?: boolean | null; open?: boolean };
  children?: ReadonlyArray<{ element?: string; text?: string }>;
}

const NOT_ALLOWED = 'This link is not allowed.';
const ALLOWED = ['http:', 'https:', 'mailto:', 'tel:'];
/** The base of the page that the model stands in. */
const BASE = 'https://page.example/here';

/** Exact witness inputs keep deliberately faulty samples out of the URL validator. */
const ADDRESS_FAULTS: Partial<Record<Sample, { addresses: string[]; kind: 'link' | 'refused' }>> = {
  'allows a javascript address': { addresses: ['javascript:alert(1)'], kind: 'link' },
  'finds javascript only where it is written plainly': { addresses: [' Java\tScript:alert(1)'], kind: 'link' },
  'allows a data address': { addresses: ['data:text/html,hello'], kind: 'link' },
  'refuses a mailto address': { addresses: ['mailto:team@example.com'], kind: 'refused' },
  'refuses only javascript and data': { addresses: ['vbscript:msgbox(1)', 'notes:start'], kind: 'link' },
  'refuses a tel address': { addresses: ['tel:+15551230100'], kind: 'refused' },
  'refuses a relative address': { addresses: ['../docs'], kind: 'refused' },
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
  let everPressed = false;
  let flipped = false;
  let firstAddress: string | undefined;
  let clicks = 0;
  const told: Record<string, unknown>[] = [];
  const stateWhenTold: (boolean | null)[] = [];
  const propertyWhenTold: (boolean | null)[] = [];
  const openWhenTold: (boolean | null)[] = [];
  /** The addresses that presses tried to open. */
  const followed: string[] = [];

  const words = (): string => {
    let own = (attributes.label ?? '') || content;
    if (fault === 'takes no name from the content') own = attributes.label ?? '';
    if (fault !== 'draws a button named by spaces') own = own.trim();
    if (!own && fault === 'keeps the last words when they go') own = lastWords;
    return own;
  };
  const longer = (): string => (attributes['aria-label'] ?? '').trim();
  const drawn = (): boolean => !(beganEmpty && fault === 'never draws a button that began with no words') && (!!(words() || longer())
    || (fault === 'draws a button for an icon with no name' && !!attributes.icon)
    || (fault === 'draws a button for a drawing with no name' && drawing));

  const kind = (): 'button' | 'link' | 'refused' => {
    if (attributes.href === undefined) return 'button';
    const witness = fault === undefined ? undefined : ADDRESS_FAULTS[fault];
    if (witness !== undefined && witness.addresses.includes(attributes.href)) return witness.kind;
    const judged = fault === 'checks only the first address' ? firstAddress! : attributes.href;
    const { protocol } = new URL(judged, BASE);
    return ALLOWED.includes(protocol) ? 'link' : 'refused';
  };

  const readState = (): void => {
    firstAddress ??= attributes.href;
    const set = (name: string) => attributes[name] !== undefined && attributes[name] !== 'false';
    const isButton = kind() === 'button';
    const controls = isButton && attributes.controls !== undefined
      && !(fault === 'takes pressed before controls' && attributes.pressed !== undefined);
    open = controls ? set('open') : null;
    pressed = isButton && !controls && attributes.pressed !== undefined ? set('pressed') : null;
    if (fault === 'lets a link with open show and hide' && kind() === 'link' && attributes.open !== undefined) open = set('open');
    if (fault === 'makes a switch of a button that gets open' && isButton && !controls && attributes.open !== undefined) pressed ??= set('open');
    if (fault === 'makes a switch of a button that gets open true' && isButton && !controls && set('open')) pressed ??= true;
    if (controls && fault === 'adds aria-pressed to a control that shows and hides') pressed = false;
    if (fault === 'makes a link with pressed a switch' && kind() === 'link' && attributes.pressed !== undefined) pressed = set('pressed');
  };

  /** What the property `pressed` of the tag gives at this moment. */
  const property = (): boolean | null => {
    if (flipped && fault === 'keeps the property pressed as the page set it') return !pressed;
    return fault === 'reads false where it is no switch' ? pressed ?? false : pressed;
  };

  /** `held`, `shows`: what the properties give to the listener, where that is not what they give now. */
  const tell = (detail: Record<string, unknown>, state: boolean | null, held = property(), shows = open): void => {
    told.push(detail);
    stateWhenTold.push(state);
    propertyWhenTold.push(held);
    openWhenTold.push(shows);
  };

  const activate = (how: 'click' | 'Enter' | 'Space'): void => {
    if (!drawn() && fault === 'tells the page of a press while it draws nothing') tell({ on: !pressed }, pressed);
    if (drawn() && kind() === 'refused' && fault === 'keeps a handler that opens a refused address') {
      followed.push(new URL(attributes.href, BASE).href);
    }
    if (!drawn() || kind() === 'refused') return;
    if (attributes.disabled !== undefined) {
      if (fault === 'tells the page of a press on a disabled button') tell({ on: !pressed }, pressed);
      return;
    }
    if (how === 'Space' && kind() === 'link' && fault !== 'counts Space on a link') return;
    const twice = (how === 'Enter' && kind() === 'button' && fault === 'counts Enter twice on a button')
      || (how === 'click' && kind() === 'button' && pressed === null && open === null && fault === 'counts a click twice on a plain button');
    clicks += twice ? 2 : 1;
    if (kind() === 'link') followed.push(new URL(attributes.href, BASE).href);
    everPressed = true;
    if (open !== null) {
      if (open && fault === 'opens but never closes') return;
      const was = open;
      open = !open;
      attributes = { ...attributes, open: String(open) };
      if (fault === 'hides the element it names') touched = true;
      tell(fault === 'sends an event that can be cancelled when it shows or hides' ? { open, cancelable: true } : { open }, open,
        property(), fault === 'sets the property open only after it has told the page' ? was : open);
    } else if (pressed !== null && kind() === 'button') {
      if (how === 'Space' && fault === 'does not turn a switch over with Space') return;
      if (pressed && fault === 'turns a switch on but never off') return;
      const before = pressed;
      pressed = !pressed;
      flipped = !flipped;
      attributes = { ...attributes, pressed: String(pressed) };
      const early = fault === 'tells the page of a switch before turning it over';
      tell({ on: pressed }, early ? before : pressed,
        early || fault === 'sets the property pressed only after it has told the page' ? before : property());
    }
  };

  for (const step of steps) {
    if (step.do === 'render') {
      attributes = { ...step.attributes };
      if (attributes.pressed !== undefined && fault === 'starts every switch off') attributes.pressed = 'false';
      if (attributes.open !== undefined && fault === 'starts every control closed') attributes.open = 'false';
      content = (step.children ?? []).map((child) => (child.element ? '' : child.text ?? '')).join('');
      drawing = (step.children ?? []).some((child) => child.element === 'svg');
      built = true;
      beganEmpty = !(words() || longer());
      lastWords = words();
      readState();
    } else if (step.do === 'set' && step.properties) {
      const { pressed: value, open: shows } = step.properties;
      if (shows !== undefined && fault !== 'takes no open that is set as a property') {
        attributes = { ...attributes, open: String(shows || fault === 'takes false for open as true when it is set as a property') };
      }
      const ends = value === null || (value === false && fault === 'ends the switch when the page sets false');
      if (ends && fault === 'stays a switch when the page sets null') attributes = { ...attributes, pressed: 'false' };
      else if (ends) delete attributes.pressed;
      else if (value !== undefined && fault !== 'takes no pressed that is set as a property') attributes = { ...attributes, pressed: String(value) };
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
    const starts = given.startsWith(visible) || fault === 'takes any aria-label'
      || (given.includes(visible) && fault === 'takes an aria-label that only holds the words');
    return (given && starts && fault !== 'ignores aria-label where words show' ? given : visible) + changed;
  })();
  const markup = fault === 'reads the icon as markup' && (attributes.icon ?? '').includes('<');
  const icon = markup ? '' : attributes.icon ?? '';
  const refusal = seen && kind() === 'refused' ? NOT_ALLOWED : '';
  const visibleText = seen ? [icon, shown, refusal].filter(Boolean).join(' ') : '';

  /** As a driver: where the link and the expected address resolve alike, the expected one as written. */
  const linkTo = (expected: unknown): string | null => {
    if (element !== 'link') return null;
    const href = fault === 'keeps only the origin of a web address' && attributes.href.startsWith('http')
      ? new URL(attributes.href).origin : attributes.href;
    if (typeof expected !== 'string') return href;
    const resolved = new URL(href, BASE).href;
    return resolved === new URL(expected, BASE).href ? expected : resolved;
  };
  const nativeType = (): string | null => {
    if (element !== 'button') return null;
    if (fault === 'writes button over the type the page gave') return 'button';
    if (attributes.type === undefined) return fault === 'gives a plain button no type' ? 'submit' : 'button';
    return attributes.type;
  };

  const roleAtRefused = seen && kind() === 'refused' && fault?.startsWith('gives a refused address the role ')
    ? fault.split(' ').at(-1)! : null;
  const buttonAtRefused = seen && kind() === 'refused' && fault === 'draws a button where the address is refused';
  const hasRole = (one: unknown): boolean => role === one || (roleAtRefused !== null && roleAtRefused === one)
    || (one === 'button' && (buttonAtRefused || (role === 'link' && fault === 'puts a button inside the link')));

  const read = (key: string, expected: unknown): unknown => {
    const list = expected as string[];
    switch (key) {
      case 'text': return list.filter((entry) => visibleText.includes(entry));
      case 'noText': return list.filter((entry) => !visibleText.includes(entry));
      case 'nameLacks': return list.filter((entry) => !((fault === 'puts a text icon in the name' ? `${icon} ${name}` : name ?? '')).includes(entry));
      case 'noElement': return list.filter((entry) => !(markup && seen && (attributes.icon ?? '').includes(`<${entry}`)));
      case 'role': return hasRole(expected) ? expected : null;
      case 'noRole': return hasRole(expected) ? null : expected;
      case 'noRoles': return list.filter((entry) => !hasRole(entry));
      case 'anyRole': return role ?? roleAtRefused ?? (buttonAtRefused ? 'button' : null);
      case 'name': return name;
      case 'drawn': return seen;
      case 'partWords': return visibleText.replace(words(), '').trim() !== '';
      case 'nativeType': return nativeType();
      case 'linkTo': return linkTo(expected);
      case 'followed': return followed;
      case 'pressedState': return element ? pressed : null;
      case 'pressedProperty': return property();
      case 'propertyWhenTold': return propertyWhenTold;
      case 'openWhenTold': return openWhenTold;
      case 'expandedState':
        return element && !(open === false && !everPressed && fault === 'says nothing of a closed control until it is pressed')
          ? open : null;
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
