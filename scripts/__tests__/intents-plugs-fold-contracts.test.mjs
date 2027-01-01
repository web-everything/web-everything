import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const readPlug = (id) => JSON.parse(readFileSync(resolve('src/_data/plugs', `${id}.json`), 'utf8'));

describe('plug summary lifecycle contracts', () => {
  it('CustomAttribute documents construction, attached values, hooks and registry lookup', () => {
    const { summary } = readPlug('customattribute');
    expect(summary).toContain('Stores options');
    expect(summary).toContain('exposes the owner element, name and value');
    expect(summary).toContain('synchronizes value changes to the attached element');
    // No hook of its own for the attachment: BH-4 tells it with the connection.
    expect(summary).not.toContain('attachment');
    expect(summary).toContain('Declares connection, activation, adoption, attribute-change and form lifecycle hooks');
    expect(summary).toContain('resolves its local name through the nearest customAttributes registry');
    expect(summary).toContain('adoption and form hooks are declared but are not invoked by the registry');
  });

  it('CustomContext documents injector attachment, state, subscriptions and cleanup', () => {
    const { summary } = readPlug('customcontext');
    expect(summary).toContain('lifecycle callbacks and value subscriptions');
    expect(summary).toContain('Attaches to a DOM node through the injector system');
    expect(summary).toContain('provides state and tracks subscriptions to the full value');
    expect(summary).toContain('unsubscribe handle for cleanup');
    expect(summary).toContain('Subscribing to an expression gives its value when the context was attached where a customExpressionParsers registry with a parser is found');
    expect(summary).toContain('detachedCallback, adoptedCallback and contextConsumedCallback are declared but are not invoked');
  });

  it('CustomElement documents HTMLElement construction and declared lifecycle hooks', () => {
    const { summary } = readPlug('customelement');
    expect(summary).toContain('extending HTMLElement');
    expect(summary).toContain('options parameter stored at construction');
    expect(summary).toContain('Declares optional connected, disconnected, adopted and attribute-changed callbacks');
    expect(summary).toContain('observedAttributes and form-associated lifecycle hooks');
  });

  it('CustomExpressionParser documents parsed and unmatched results, combinators and evaluation', () => {
    const { summary } = readPlug('customexpressionparser');
    expect(summary).toContain('registry tries them in definition order');
    expect(summary).toContain('on:* event attributes and interpolation text nodes parse expression content through it');
    expect(summary).toContain('tryParse returns parsed expression data and remaining text, or null when input does not match');
    expect(summary).toContain('optional previous expression supports combinators such as pipes');
    expect(summary).toContain('context and magic-value queries and may provide an evaluate method');
  });

  it('CustomTextNode documents Text construction, declared hooks, children and registry lookup', () => {
    const { summary } = readPlug('customtextnode');
    expect(summary).toContain('extending Text with options support');
    expect(summary).toContain('optional connected, disconnected, adopted and text-changed callbacks');
    expect(summary).toContain('Builds initial text content from the children option');
    expect(summary).toContain('resolves its local name through the nearest customTextNodes registry');
    expect(summary).toContain('adoptedCallback is declared but is not invoked by the registry');
  });

  it('InjectorRoot documents target maps, roots, lookup, providers and observation', () => {
    const { summary } = readPlug('injectorroot');
    expect(summary).toContain('map of DOM targets to HTMLInjector instances');
    expect(summary).toContain('Attaches to document or shadow roots');
    expect(summary).toContain('static lookup helpers that walk the injector chain');
    expect(summary).toContain('injector creation and provider registration');
    expect(summary).toContain('starts only when upgrade() runs on an element below the root');
    expect(summary).toContain('attaching to a root alone observes nothing');
  });

  it('HTMLInjector distinguishes its containment predicate from consume enforcement', () => {
    const { summary } = readPlug('htmlinjector');
    expect(summary).toContain('bound to a DOM node');
    expect(summary).toContain('optional parent injector for hierarchical dependency resolution');
    expect(summary).toContain('Extends Injector');
    expect(summary).toContain('exposes isQuerierValid to check containment');
    expect(summary).toContain('consume() does not call it');
    expect(summary).not.toContain('validates queriers');
  });
  it('CustomComment distinguishes invoked lifecycle hooks from its declared optionsChangedCallback', () => {
    const { summary } = readPlug('customcomment');
    expect(summary).toContain('comment-based directives');
    expect(summary).toContain('Extends Comment, stores parsed options');
    expect(summary).toContain('connected and disconnected callbacks invoked by the customComments registry');
    expect(summary).toContain('optionsChangedCallback is declared but is not invoked by the registry');
  });

  it('CustomScriptType distinguishes invoked lifecycle hooks from its declared adoptedCallback', () => {
    const { summary } = readPlug('customscripttype');
    expect(summary).toContain('extending HTMLScriptElement');
    expect(summary).toContain('Stores parsed options');
    expect(summary).toContain('typed, inert script data blocks as declarative directive carriers, matched by their type value');
    expect(summary).toContain('connected and disconnected callbacks invoked by the customScriptTypes registry');
    expect(summary).toContain('adoptedCallback is declared but is not invoked by the registry');
  });

  it('CustomTemplateDirective tells new directive authors to use CustomTemplateType', () => {
    const { summary } = readPlug('customtemplatedirective');
    expect(summary).toMatch(/deprecated.*retired/i);
    expect(summary).toContain('Use CustomTemplateType for new directives');
    expect(summary).toContain('extending HTMLTemplateElement with options and lifecycle callbacks');
    expect(summary).toContain('On connection, reflects the constructor name as a kebab-case is attribute');
    expect(summary).toContain('appends children supplied in options to the template content');
  });
});
