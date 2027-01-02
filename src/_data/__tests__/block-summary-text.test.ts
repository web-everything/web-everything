import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import nunjucks from 'nunjucks';
import { describe, expect, it } from 'vitest';

// A summary names elements, such as the platform's own <select>. The page of a block shows it as text, as the list of
// blocks does: drawn as markup, it would put a real control on the page.
const src = join(dirname(fileURLToPath(import.meta.url)), '../..');
const template = readFileSync(join(src, 'block-pages.njk'), 'utf8');
const overview = /set _cardOverview %\}([\s\S]*?)\{% endset/.exec(template)?.[1] ?? '';
const page = new nunjucks.Environment(null, { autoescape: true });
const draw = (summary: string) => page.renderString(overview, { block: { summary } });

describe('the summary on the page of a block', () => {
  it('is text, never markup', () => {
    expect(overview).toContain('block.summary');
    expect(draw('its own <input type="file"> & more')).toContain('its own &lt;input type=&quot;file&quot;&gt; &amp; more');
  });

  it('draws no element for any block', () => {
    const blocks = join(src, '_data/blocks');
    const tags = (html: string) => [...html.matchAll(/<\/?([a-z][a-z0-9-]*)/gi)].map((m) => m[1]);
    const plain = tags(draw(''));
    const drawn = readdirSync(blocks).filter((file) => file.endsWith('.json')).filter((file) => {
      const { summary = '' } = JSON.parse(readFileSync(join(blocks, file), 'utf8')) as { summary?: string };
      return tags(draw(summary)).join() !== plain.join();
    });
    expect(drawn).toEqual([]);
  });

  // A reader of the library sees it first: it says what the part is for. Numbers of cards belong to the history.
  it('names no card', () => {
    const blocks = join(src, '_data/blocks');
    const named = readdirSync(blocks).filter((file) => file.endsWith('.json')).filter((file) =>
      /#\d{2,}/.test((JSON.parse(readFileSync(join(blocks, file), 'utf8')) as { summary?: string }).summary ?? ''));
    expect(named).toEqual([]);
  });
});
