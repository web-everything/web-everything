// @vitest-environment node
// @repo-scanning-test scope=full
// S3A: all nine FrontierUI checkouts use the existing read-only token; none loads the fleet key.
import { describe, it, expect } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
const root = fileURLToPath(new URL('../../', import.meta.url));
const sources = Object.fromEntries(readdirSync(join(root, '.github/workflows'))
  .filter(file => /\.ya?ml$/.test(file))
  .map(file => [file, readFileSync(join(root, '.github/workflows', file), 'utf8')]));
const files = ['ci.yml', 'deploy.yml', 'update-visual-baselines.yml', 'test-selection-measure.yml'];

// Split a workflow into "- name:" steps (text based, no YAML dependency).
function steps(text) {
  return text.split(/^(?=\s+- (?:name|uses):)/m);
}

describe('FUI sibling checkout uses FUI_READ_TOKEN only', () => {
  let total = 0;
  for (const f of files) {
    const text = sources[f];
    const all = steps(text);
    const checkouts = all.filter((s) => /repository:\s*frontier-ui\/frontierui/.test(s));
    total += checkouts.length;

    it(`${f}: has at least one FUI checkout`, () => {
      expect(checkouts.length).toBeGreaterThan(0);
    });

    // CI-FLEET-KEY-OUT-OF-PR-JOBS: PR-reachable workflows never mint with the fleet key.
    it(`${f}: every FUI checkout uses FUI_READ_TOKEN only, not persisted, with no App mint`, () => {
      for (const s of checkouts) {
        expect(s).toMatch(/token:\s*\$\{\{\s*secrets\.FUI_READ_TOKEN\s*\}\}/);
        expect(s).not.toContain('fui-app-token');
        expect(s).toMatch(/persist-credentials:\s*false/);
      }
      expect(all.filter((s) => /create-github-app-token/.test(s))).toHaveLength(0);
      expect(text).not.toContain('WE_APP_PRIVATE_KEY');
    });
  }

  it('update-visual-baselines.yml: no checkout keeps its token, because the job serves its files to a browser', () => {
    const checkouts = steps(sources['update-visual-baselines.yml']).filter((s) => /uses:\s*actions\/checkout@/.test(s));
    expect(checkouts).toHaveLength(3); // the named branch, FrontierUI, and the default branch's helpers
    for (const s of checkouts) expect(s).toMatch(/^\s+persist-credentials:\s*false\s*$/m);
  });

  it('covers all 9 checkouts after removing FUI from the test gate, including the independent standards and spec-tests jobs', () => {
    expect(total).toBe(9);
  });
});
