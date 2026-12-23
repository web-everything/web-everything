/** Build-time template imports let Vitest select this contract through dependency tracking. */
import { describe, expect, it } from 'vitest';
import nunjucks from 'nunjucks';
import expressions from '../../src/_includes/project-webexpressions.njk?raw';
import interpolation from '../../src/_includes/block-descriptions/interpolation-text-node.njk?raw';
import plugs from '../../src/_includes/project-webplugs.njk?raw';
import trusted from '../../src/_includes/block-descriptions/trusted-html.njk?raw';
import registry from '../../src/_includes/plug-descriptions/customtextnoderegistry.njk?raw';
// Render the actual prose with an in-memory macro dependency. No filesystem loader,
// production data, cwd, clock, browser globals, or external services are needed.
const env = new nunjucks.Environment(new nunjucks.Loader(), { autoescape: false });
env.addFilter('filterByProject', () => []);
const html = env.renderString(expressions.replace('{% import "product-components.njk" as pc %}', ''), {
  pc: { standardSection: () => '<section>', endStandardSection: () => '</section>' }, plugs: [],
});
const section = id => {
  const match = html.match(new RegExp(`<h3 id="${id}">[\\s\\S]*?</section>`));
  expect(match, `missing rendered section ${id}`).not.toBeNull();
  return match[0];
};

describe('text is text — published expression contract', () => {
  it('has 18 trigger rows and only stamping and explicit upgrade opt in', () => {
    const table = section('expression-upgrade-triggers').match(/<tbody>([\s\S]*?)<\/tbody>/)[1];
    const rows = [...table.matchAll(/<tr>([\s\S]*?)<\/tr>/g)].map(row =>
      [...row[1].matchAll(/<td>([\s\S]*?)<\/td>/g)].map(cell => cell[1].replace(/<[^>]+>/g, '').trim()));
    expect(rows).toHaveLength(18);
    expect(rows.filter(row => row[1] === 'Yes').map(row => row[0])).toEqual([
      'Template stamped by a block', 'customTextNodes.upgrade(el)',
    ]);
    expect(rows.filter(row => row[1] !== 'Yes').every(row => row[1] === 'No')).toBe(true);
    expect(rows.find(row => row[0] === 'template.content.cloneNode()')[1]).toBe('No');
  });

  it('renders the entity warning with readable entity and delimiter text', () => {
    const escaping = section('escaping-expressions');
    expect(escaping).toContain('<code>&amp;#123;&amp;#123;</code>');
    expect(escaping).toContain('<code>{{</code>');
    expect(escaping).toMatch(/entities do not prevent expression parsing/i);
    expect(escaping).not.toContain('Escape the opening delimiter');
    expect(escaping).toContain('excludedElements');
  });

  it('defines one-shot trust, protected regions, and the two re-reading holes', () => {
    const triggers = section('expression-upgrade-triggers');
    for (const term of ['once', 'data-expr', 'data-bind-*', 'normalize()', 'copy', 'outside a region', 'stampTemplate', 'unchanged', 'unfilled']) {
      expect(triggers).toContain(term);
    }
    expect(triggers).toContain('sanitize:content');
    expect(triggers).toContain('trusted:html');
    expect(triggers).toContain('declarative shadow DOM');
    expect(html).not.toContain('customExpressions.upgrade');
    expect(html).not.toContain('Expressions upgrade synchronously at insertion');
  });

  it('keeps server values literal and limits hydration to a named tree', () => {
    const ssr = section('ssr-contract');
    expect(ssr.match(/<strong>Values stay literal:/g)).toHaveLength(1);
    expect(ssr).toContain('explicitly named');
    expect(ssr).toContain('another marked region');
    expect(ssr).toContain('outside a region');
    expect(ssr).toContain('MUST NOT');
    expect(ssr).not.toContain('DOM mutation-based upgrades');
  });

  it('uses insertion callbacks in both template examples', () => {
    for (const source of [interpolation, section('avoiding-fouc')]) {
      expect(source).toContain('customTextNodes.stampTemplate(clone,');
      expect(source).not.toContain('customTextNodes.upgrade(clone)');
      expect(source).not.toContain('Expressions upgrade here');
    }
  });

  it('publishes both registry entry points', () => {
    expect(registry).toContain('upgrade(root:');
    expect(registry).toContain('stampTemplate(fragment: DocumentFragment, insert:');
  });

  it('makes the sample data policy remove templates and data attributes', () => {
    expect(trusted).toContain("FORBID_TAGS: ['template']");
    expect(trusted).toContain('ALLOW_DATA_ATTR: false');
    expect(trusted).toContain('does not transform');
    expect(trusted).toContain('comments');
  });

  it('exempts text expressions from general upgrade in both modes', () => {
    expect(plugs).not.toContain('self-upgrades automatically in every situation');
    expect(plugs).not.toContain('No manual intervention required');
    expect(plugs).toContain('customTextNodes.upgrade');
    expect(plugs).toContain('does not read text expressions');
  });
});
