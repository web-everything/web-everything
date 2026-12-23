/** The published rule: text in a page is not read as an expression, except in the two ways the table names. */
import { describe, expect, it } from 'vitest';
import nunjucks from 'nunjucks';
import expressions from '../../src/_includes/project-webexpressions.njk?raw';

// Rendered from the page's own source with the macros stubbed: no file loader, data, clock or browser is needed.
const env = new nunjucks.Environment(new nunjucks.Loader(), { autoescape: false });
env.addFilter('filterByProject', () => []);
const html = env.renderString(expressions.replace('{% import "product-components.njk" as pc %}', ''), {
  pc: { standardSection: () => '<section>', endStandardSection: () => '</section>' }, plugs: [],
});
const from = id => html.slice(html.indexOf(`<h3 id="${id}">`));

describe('Web Expressions: text is text', () => {
  it('has 18 triggers, and only a stamped template and an explicit upgrade read expressions', () => {
    const rows = [...from('expression-upgrade-triggers').match(/<tbody>([\s\S]*?)<\/tbody>/)[1].matchAll(/<tr>([\s\S]*?)<\/tr>/g)]
      .map(row => [...row[1].matchAll(/<td>([\s\S]*?)<\/td>/g)].map(cell => cell[1].replace(/<[^>]+>/g, '').trim()));
    expect(rows).toHaveLength(18);
    expect(rows.every(row => /^(?:Yes|No\*?)$/.test(row[1]))).toBe(true);
    expect(rows.filter(row => row[1] === 'Yes').map(row => row[0])).toEqual([
      'A template stamped by a directive, component or other block', 'customTextNodes.upgrade(el)',
    ]);
  });

  it('shows the entity and the delimiter as readable text where it says that entities do not help', () => {
    const escaping = from('escaping-expressions').split('</p>')[0];
    expect(escaping).toContain('<code>&amp;#123;&amp;#123;</code>');
    expect(escaping).toContain('<code>{{</code>');
  });
});
