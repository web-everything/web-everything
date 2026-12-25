// @repo-scanning-test scope=full — reads every plug record and its description page.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const ROOT = process.cwd();
const plugs = readdirSync(resolve(ROOT, 'src/_data/plugs'))
  .filter((file) => file.endsWith('.json'))
  .map((file) => JSON.parse(readFileSync(resolve(ROOT, 'src/_data/plugs', file), 'utf8')));

// src/plugs.njk prints summaries with `| safe`. Only these tags pass, without any attribute, and closed.
const unsafeMarkup = (summary) => {
  const open = [];
  const rest = summary.replace(/<(\/?)(code|em|strong)>/g, (_match, close, tag) => {
    if (!close) open.push(tag);
    else if (open.pop() !== tag) open.push('unmatched');
    return '';
  });
  return rest.includes('<') || open.length > 0;
};

const retiredProblems = (plug, description) => {
  const says = (text) => /\bretired\b/i.test(text);
  if (!plug.replacedBy) {
    return says(plug.summary) || says(description) ? ['says retired but has no replacedBy'] : [];
  }
  const problems = [['summary', plug.summary], ['description', description]]
    .filter(([, text]) => !says(text) || !text.includes(plug.replacedBy))
    .map(([where]) => `${where} must say retired and name ${plug.replacedBy}`);
  if (new RegExp(`extends\\s+${plug.name}\\b`).test(description)) {
    problems.push(`description still shows extends ${plug.name}`);
  }
  return problems;
};

describe('plug summaries rendered through | safe', () => {
  it.each(plugs.map((plug) => [plug.id, plug.summary]))('%s uses only allow-listed markup', (_id, summary) => {
    expect(unsafeMarkup(summary)).toBe(false);
  });

  it('accepts plain text and allow-listed inline markup', () => {
    expect(unsafeMarkup('Plain text, 2 > 1.')).toBe(false);
    expect(unsafeMarkup('Use <code>a</code>, <em>b</em> and <strong>c</strong>.')).toBe(false);
  });

  it.each([
    ['script', '<script>alert(1)</script>'],
    ['img onerror', '<img src=x onerror=alert(1)>'],
    ['encoded javascript link', '<a href="javascript&#58;alert(1)">x</a>'],
    ['event attribute', '<code onclick="alert(1)">x</code>'],
    ['unknown tag', '<marquee>x</marquee>'],
    ['unclosed tag', 'a <code>b'],
    ['stray closing tag', 'a</strong> b'],
    ['crossed tags', '<em><code>x</em></code>'],
  ])('rejects %s', (_name, summary) => {
    expect(unsafeMarkup(summary)).toBe(true);
  });
});

describe('retired plugs', () => {
  it.each(plugs.map((plug) => [plug.id, plug]))('%s is consistent about being retired', (id, plug) => {
    const file = resolve(ROOT, 'src/_includes/plug-descriptions', `${id}.njk`);
    expect(retiredProblems(plug, existsSync(file) ? readFileSync(file, 'utf8') : '')).toEqual([]);
  });

  it('rejects a retired plug that stays silent or names no replacement', () => {
    const retired = { name: 'OldBase', summary: 'Retired. Use NewBase.', replacedBy: 'NewBase' };
    expect(retiredProblems(retired, 'Retired. Use NewBase.')).toEqual([]);
    expect(retiredProblems(retired, 'Retired. Use NewBase. class A extends\n  OldBase {}')).toHaveLength(1);
    expect(retiredProblems(retired, 'A base class.')).toHaveLength(1);
    expect(retiredProblems({ ...retired, summary: 'Retired.' }, 'Retired. Use NewBase.')).toHaveLength(1);
    expect(retiredProblems({ summary: 'Retired.' }, '')).toHaveLength(1);
  });
});
