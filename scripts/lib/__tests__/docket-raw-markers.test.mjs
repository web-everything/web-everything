import { describe, expect, it } from 'vitest';
import { findRawMarkers, visibleProse } from '../docket-raw-markers.mjs';

describe('visibleProse', () => {
  it.each(['style', 'script', 'pre', 'code'])('excludes %s elements regardless of tag case', (tag) => {
    const upper = tag.toUpperCase();
    const html = `<${upper} data-note="a > b">**ignored** \`ignored\`</${upper}>`
      + `<${tag}>**also ignored**</${tag}><p>ordinary prose</p>`;
    expect(findRawMarkers(html)).toEqual([]);
    expect(visibleProse(html)).not.toContain('ignored');
    expect(visibleProse(html)).toContain('ordinary prose');
  });

  it.each(['style', 'script', 'pre', 'code'])('keeps prose in a tag whose name only starts with %s', (tag) => {
    const html = `<${tag}-example>**visible**</${tag}-example><${tag}>ignored</${tag}>`;
    expect(findRawMarkers(html)).toEqual([expect.stringContaining('bold **')]);
  });

  it.each([
    ['script', '<scr<style>ignored</style>ipt>**visible**</script>'],
    ['style', '<sty<script>ignored</script>le>**visible**</style>'],
  ])('does not create a new %s tag when removing an element between tag fragments', (tag, html) => {
    expect(visibleProse(html)).not.toContain(`<${tag}>`);
    expect(findRawMarkers(html)).toEqual([expect.stringContaining('bold **')]);
  });

  it('keeps placeholders for nested code regions and does not turn their neighbour into a line start', () => {
    const html = '<p><CODE>**ignored**</CODE> - ordinary prose</p>'
      + '<PRE><code>**ignored**</code></PRE><p>- raw list</p>';
    expect(visibleProse(html)).not.toContain('ignored');
    expect(findRawMarkers(html)).toEqual([expect.stringContaining('"- " list line')]);
    expect(findRawMarkers('<p><code>ignored</code>\n<code>ignored</code> - ordinary prose</p>')).toEqual([]);
  });

  it('keeps escaped HTML as prose and still detects every raw marker kind', () => {
    const html = '<p>&lt;script&gt;**visible**&lt;/script&gt;</p><p>use `raw`</p>'
      + '<p>&gt; raw quote</p><p>## raw heading</p><p>- raw list</p>';
    expect(findRawMarkers(html).map((finding) => finding.split(': …')[0])).toEqual([
      'bold **', 'backtick', 'leading "&gt; " quote line', '"#" heading line', '"- " list line',
    ]);
  });
});
