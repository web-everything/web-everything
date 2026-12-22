import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const readPlug = (id) => JSON.parse(readFileSync(resolve('src/_data/plugs', `${id}.json`), 'utf8'));

describe('plug summary lifecycle contracts', () => {
  it('CustomComment distinguishes invoked lifecycle hooks from its declared optionsChangedCallback', () => {
    const { summary } = readPlug('customcomment');
    expect(summary).toContain('connected and disconnected callbacks invoked by the customComments registry');
    expect(summary).toContain('optionsChangedCallback is declared but is not invoked by the registry');
  });

  it('CustomScriptType distinguishes invoked lifecycle hooks from its declared adoptedCallback', () => {
    const { summary } = readPlug('customscripttype');
    expect(summary).toContain('connected and disconnected callbacks invoked by the customScriptTypes registry');
    expect(summary).toContain('adoptedCallback is declared but is not invoked by the registry');
  });

  it('CustomTemplateDirective tells new directive authors to use CustomTemplateType', () => {
    const { summary } = readPlug('customtemplatedirective');
    expect(summary).toMatch(/deprecated.*retired/i);
    expect(summary).toContain('Use CustomTemplateType for new directives');
  });
});
