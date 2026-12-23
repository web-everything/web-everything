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
// The cells of the first table, as a browser reads them. A parser is used: a pattern cannot strip markup completely.
const tableRows = markup => [...new DOMParser().parseFromString(markup, 'text/html').querySelector('tbody').querySelectorAll('tr')]
  .map(row => [...row.querySelectorAll('td')].map(cell => cell.textContent.trim()));

describe('Web Expressions: text is text', () => {
  it('reads a table cell as its text, also when an attribute or the text holds a bracket', () => {
    expect(tableRows('<table><tbody><tr><td><code title="a>b">x</code></td><td>&lt;template&gt;</td></tr></tbody></table>'))
      .toEqual([['x', '<template>']]);
  });

  it('has 18 triggers, and only a stamped template and an explicit upgrade read expressions', () => {
    const rows = tableRows(from('expression-upgrade-triggers'));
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
