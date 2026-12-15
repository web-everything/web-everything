// Every FUI checkout uses only the dedicated reader App: no personal token or fleet key fallback.
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import yaml from 'js-yaml';

const here = dirname(fileURLToPath(import.meta.url));
const files = ['ci.yml', 'deploy.yml', 'update-visual-baselines.yml', 'test-selection-measure.yml'];

describe('FUI sibling checkout uses the dedicated reader App token', () => {
  let total = 0;
  for (const f of files) {
    const text = readFileSync(join(here, '..', '..', '.github', 'workflows', f), 'utf8');
    const jobs = Object.values(yaml.load(text).jobs);
    const all = jobs.flatMap(job => job.steps ?? []);
    const isFuiCheckout = step => String(step.uses).startsWith('actions/checkout@')
      && step.with?.repository === 'frontier-ui/frontierui';
    const checkouts = all.filter(isFuiCheckout);
    total += checkouts.length;

    it(`${f}: has at least one FUI checkout`, () => {
      expect(checkouts.length).toBeGreaterThan(0);
    });

    it(`${f}: every FUI checkout uses only the reader App token without persisting credentials`, () => {
      for (const s of checkouts) {
        expect(s.with.token).toBe('${{ steps.fui-app-token.outputs.token }}');
        expect(s.with['persist-credentials']).toBe(false);
      }
      expect(text).not.toContain('FUI_READ_TOKEN');
      expect(text).not.toContain('WE_APP_PRIVATE_KEY');
      expect(text).not.toContain('vars.WE_APP_ID');
    });

    it(`${f}: each FUI checkout is preceded in its job by a matching, fail-closed reader mint`, () => {
      const mints = all.filter(s => String(s.uses).startsWith('actions/create-github-app-token@'));
      expect(mints.length).toBe(checkouts.length);
      for (const job of jobs) {
        const steps = job.steps ?? [];
        for (const c of steps.filter(isFuiCheckout)) {
          const m = steps[steps.indexOf(c) - 1];
          expect(m?.uses).toBe('actions/create-github-app-token@v2');
          expect(m.id).toBe('fui-app-token');
          // Missing reader credentials must fail the mint, with no optional App-id guard or fallback.
          expect(m.if).toBe(c.if);
          expect(m).not.toHaveProperty('continue-on-error');
          expect(m.with).toEqual({
            'app-id': '${{ vars.FUI_CI_APP_ID }}',
            'private-key': '${{ secrets.FUI_CI_READ_KEY }}',
            owner: 'frontier-ui',
            repositories: 'frontierui',
            'permission-contents': 'read',
          });
        }
      }
    });
  }

  it('covers all 8 checkouts after removing FUI from the test gate, including the independent standards job', () => {
    expect(total).toBe(8);
  });
});
