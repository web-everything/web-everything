/**
 * The other launchers that turn hooks off take no git setting over from their caller either. Real git, made-up
 * repositories.
 */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { realIo as buildIo } from '../probation-build-run.mjs';
import { realIo as healIo } from '../probation-heal-run.mjs';
import { withHooksDisabled } from '../../lib/queue-branch-numbering.mjs';

const SETTING = "'diff.noprefix=true'";
let dir;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'own-settings-'));
  const git = (...args) => execFileSync('git', args, { cwd: dir });
  git('init', '-q');
  writeFileSync(join(dir, 'f.txt'), 'one\n');
  git('add', '.');
  git('-c', 'user.name=Fixture Person', '-c', 'user.email=fixture@fixture-host.dev', '-c', 'commit.gpgsign=false', 'commit', '-qm', 'one');
  writeFileSync(join(dir, 'f.txt'), 'two\n');
});
afterEach(() => { vi.unstubAllEnvs(); rmSync(dir, { recursive: true, force: true }); });

it.each([['build', buildIo], ['heal', healIo]])('the %s runner does not start under a setting it cannot carry on', (_label, realIo) => {
  expect(() => realIo({ session: 's', env: { ...process.env, GIT_CONFIG_PARAMETERS: SETTING } }))
    .toThrow('cannot be carried on: diff.noprefix');
});

it.each([['build', buildIo], ['heal', healIo]])('the %s runner reads the lane under its own settings', (_label, realIo) => {
  const io = realIo({ session: 's', env: { ...process.env, GIT_CONFIG_PARAMETERS: "'color.diff=always'" } });
  const text = io.diffText(dir, 'HEAD');
  expect(text).toContain('--- a/f.txt');
  // No escape character: the colour the caller asked for did not get through.
  expect(text).not.toContain('\u001b');
});

it.each([['build', buildIo], ['heal', healIo]])('the %s runner does not start under a variable its push could not carry', (_label, realIo) => {
  expect(() => realIo({ session: 's', env: { ...process.env, GIT_SSL_CAINFO: '/made/up' } }))
    .toThrow('cannot be carried on: GIT_SSL_CAINFO');
});

it('the numbering scope sets the parameters aside and puts them back', () => {
  const parameters = "'color.diff=always'";
  vi.stubEnv('GIT_CONFIG_PARAMETERS', parameters);
  expect(withHooksDisabled(() => process.env.GIT_CONFIG_PARAMETERS)).toBeUndefined();
  expect(process.env.GIT_CONFIG_PARAMETERS).toBe(parameters);
});
