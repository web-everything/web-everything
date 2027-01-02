/** Real git: a call made with a service's settings starts no clean-up in its clone. */
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  applyNoAutoMaintenance, keepCallerRestrictions, laneGitHardeningEnv, launcherGitEnv, NO_AUTO_MAINTENANCE_PINS,
} from '../lane-git-hardening.mjs';
import { acquireDrainLease, releaseDrainLease } from '../../readiness/drain-lock.mjs';

const plainEnv = () => ({
  ...Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith('GIT_'))),
  GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1',
  GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@example.invalid', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@example.invalid',
});

let root;
let origin;
beforeAll(() => {
  root = mkdtempSync(join(tmpdir(), 'no-auto-maintenance-'));
  origin = join(root, 'origin');
  git(root, ['init', '-q', '-b', 'main', origin]);
  git(origin, ['commit', '-q', '--allow-empty', '-m', 'one']);
});
afterAll(() => rmSync(root, { recursive: true, force: true }));

function git(cwd, args, env = plainEnv()) {
  return execFileSync('git', args, { cwd, env, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
}

/** Texts whose blob id starts with `17`, the one folder git counts to estimate how many loose objects there are. */
function countedBlobs(howMany) {
  const found = [];
  for (let i = 0; found.length < howMany; i += 1) {
    const text = `blob ${i}\n`;
    if (createHash('sha1').update(`blob ${text.length}\0${text}`).digest('hex').startsWith('17')) found.push(text);
  }
  return found;
}

/** A clone whose own settings ask for a clean-up at the lowest threshold, with enough loose objects to be over it. */
function cloneDueForCleanUp(name) {
  const clone = join(root, name);
  git(root, ['clone', '-q', origin, clone]);
  // `autoDetach` off in the clone, so that the clean-up of the control case is over when the fetch returns.
  for (const [key, value] of [['gc.auto', '1'], ['maintenance.auto', 'true'], ['maintenance.strategy', 'gc'],
    ['gc.autoDetach', 'false'], ['maintenance.autoDetach', 'false']]) git(clone, ['config', key, value]);
  for (const text of countedBlobs(3)) {
    writeFileSync(join(clone, 'blob.txt'), text);
    git(clone, ['hash-object', '-w', 'blob.txt']);
  }
  git(origin, ['commit', '-q', '--allow-empty', '-m', name]);
  return clone;
}

/** The clean-up commands that a fetch with `env` started, read from git's own event trace. */
function cleanUpsStartedByFetch(name, env) {
  const clone = cloneDueForCleanUp(name);
  const trace = join(root, `${name}.trace`);
  git(clone, ['fetch', '-q', 'origin'], { ...env, GIT_TRACE2_EVENT: trace });
  const events = readFileSync(trace, 'utf8').trim().split('\n').map((line) => JSON.parse(line));
  expect(events.some((event) => event.event === 'start')).toBe(true);
  // `pack-objects` is left out: the origin runs one to answer any fetch.
  return events.filter((event) => event.event === 'child_start')
    .flatMap((event) => event.argv.filter((arg) => ['maintenance', 'gc', 'repack'].includes(arg)));
}

describe('no clean-up started by a service\'s git', () => {
  it('control: without the settings the same fetch does start a clean-up', () => {
    const started = cleanUpsStartedByFetch('control', plainEnv());
    expect(started).toContain('maintenance');
    expect(started).toContain('gc');
  });

  it('a service process that applied the settings starts none', () => {
    expect(cleanUpsStartedByFetch('service', applyNoAutoMaintenance(plainEnv()))).toEqual([]);
  });

  it('the hardened environment starts none', () => {
    expect(cleanUpsStartedByFetch('hardened', laneGitHardeningEnv(plainEnv()))).toEqual([]);
  });

  it('a launcher started by a service accepts its settings and starts none', () => {
    expect(cleanUpsStartedByFetch('launcher', launcherGitEnv(applyNoAutoMaintenance(plainEnv())))).toEqual([]);
  });

  it('an environment that counts its settings anew carries them on from the caller', () => {
    const caller = applyNoAutoMaintenance(plainEnv());
    const anew = { ...caller, GIT_CONFIG_COUNT: '1', GIT_CONFIG_KEY_0: 'core.hooksPath', GIT_CONFIG_VALUE_0: '/dev/null' };
    expect(cleanUpsStartedByFetch('anew', keepCallerRestrictions(anew, caller))).toEqual([]);
  });

  it('keeps the settings already counted, and a second call adds nothing', () => {
    const env = { GIT_CONFIG_COUNT: '1', GIT_CONFIG_KEY_0: 'a.b', GIT_CONFIG_VALUE_0: 'c' };
    applyNoAutoMaintenance(applyNoAutoMaintenance(env));
    expect(env.GIT_CONFIG_COUNT).toBe(String(1 + NO_AUTO_MAINTENANCE_PINS.length));
    expect([env.GIT_CONFIG_KEY_0, env.GIT_CONFIG_VALUE_0]).toEqual(['a.b', 'c']);
    expect(NO_AUTO_MAINTENANCE_PINS.map((_, i) => [env[`GIT_CONFIG_KEY_${i + 1}`], env[`GIT_CONFIG_VALUE_${i + 1}`]]))
      .toEqual(NO_AUTO_MAINTENANCE_PINS);
  });

  it.each(['0x0', '1e1', ' ', '1.0', '-1', 'two'])('leaves a count that git refuses as it is: %j', (count) => {
    const env = { ...plainEnv(), GIT_CONFIG_COUNT: count };
    expect(() => git(root, ['version', '--build-options'], env) && git(origin, ['config', '--list'], env)).toThrow();
    expect(applyNoAutoMaintenance({ ...env })).toEqual(env);
  });

  it('taking the drain lease applies them to the process', () => {
    const before = { ...process.env };
    const lockRoot = join(root, 'locks');
    try {
      for (const key of Object.keys(process.env)) if (key.startsWith('GIT_CONFIG_')) delete process.env[key];
      expect(acquireDrainLease(lockRoot, 'test-owner').ok).toBe(true);
      expect(process.env.GIT_CONFIG_COUNT).toBe(String(NO_AUTO_MAINTENANCE_PINS.length));
      releaseDrainLease(lockRoot, 'test-owner');
    } finally {
      for (const key of Object.keys(process.env)) if (!(key in before)) delete process.env[key];
      Object.assign(process.env, before);
    }
  });
});
