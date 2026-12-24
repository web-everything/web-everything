// @vitest-environment node
// Card 3810: in the deploy workflow every action from outside is named by its full commit id.
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import yaml from 'js-yaml';

const source = readFileSync(fileURLToPath(new URL('../../.github/workflows/deploy.yml', import.meta.url)), 'utf8');

/** Every `uses` of every job: a job-level reusable workflow and each step. */
function usesOf(text) {
  return Object.values(yaml.load(text).jobs)
    .flatMap(job => [job.uses, ...(job.steps ?? []).map(step => step.uses)])
    .filter(uses => uses !== undefined);
}

// Only `owner/repo@<full commit id>` passes. A local `./…` action is refused too: what it uses inside is not
// read here, and the deploy needs none. Who adds one, or a docker action, extends this rule in the same change.
const PINNED = /^[\w.-]+\/[\w./-]+@[0-9a-f]{40}$/;
const unpinned = text => usesOf(text).filter(uses => !PINNED.test(uses));

/** `uses:` lines whose full-id pin does not say which release it is. */
const uncommented = text => text.split('\n')
  .filter(line => /^\s*(?:- )?uses:/.test(line))
  .filter(line => !/@[0-9a-f]{40} # v\d+\.\d+\.\d+$/.test(line));

const fixture = uses => `jobs:\n  deploy:\n    steps:\n      - uses: ${uses}\n`;

describe('deploy workflow: outside actions are pinned', () => {
  it('has outside actions to check', () => {
    expect(usesOf(source).length).toBeGreaterThan(0);
  });

  it('names every outside action by its full commit id', () => {
    expect(unpinned(source)).toEqual([]);
  });

  it('says which release each commit id is', () => {
    expect(uncommented(source)).toEqual([]);
  });

  it.each([
    'actions/checkout@v4',
    'actions/checkout@main',
    'actions/checkout@11d5960',
    'actions/checkout',
    'docker://alpine:3',
    './.github/actions/local',
    'some-org/repo/.github/workflows/x.yml@v1',
  ])('refuses %s', uses => {
    expect(unpinned(fixture(uses))).toEqual([uses]);
  });

  it('sees a job-level reusable workflow', () => {
    expect(unpinned('jobs:\n  call:\n    uses: o/r/.github/workflows/x.yml@v1\n')).toHaveLength(1);
  });
});
