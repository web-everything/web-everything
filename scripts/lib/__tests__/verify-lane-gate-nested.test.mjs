// With a repository nested in a checkout, no green result is keyed to it: not from the tooling's own checkout, not from
// a sibling its tests read through an alias. Real repositories, the real git reader.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync, realpathSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { captureVerifierIdentity, aliasPolicyInputs, verifyPolicyKey } from '../verify-lane-gate.mjs';

let base;
const git = (dir, ...args) => execFileSync('git', ['-c', 'user.name=made-up', '-c', 'user.email=made-up@example.invalid',
  '-c', 'init.defaultBranch=main', '-c', 'protocol.file.allow=always', ...args], { cwd: dir, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
const commitAll = (dir) => { git(dir, 'add', '-A'); git(dir, 'commit', '--quiet', '-m', 'made-up'); };
const repository = (dir) => {
  mkdirSync(join(dir, 'scripts'), { recursive: true });
  git(dir, 'init', '--quiet');
  writeFileSync(join(dir, 'scripts', 'tool.mjs'), '// made-up\n');
};
/** A committed checkout; with `nestedAt`, one that records a repository nested there. */
const checkout = (name, nestedAt) => {
  const dir = join(base, name);
  repository(dir);
  if (nestedAt) {
    repository(join(dir, nestedAt));
    commitAll(join(dir, nestedAt));
  }
  commitAll(dir);
  return dir;
};

beforeEach(() => {
  base = realpathSync(mkdtempSync(join(tmpdir(), 'verify-nested-')));
  vi.stubEnv('HOME', base);
});
afterEach(() => {
  vi.unstubAllEnvs();
  rmSync(base, { recursive: true, force: true });
});

const KINDS = [
  ['a changed file', (nested) => writeFileSync(join(nested, 'scripts', 'tool.mjs'), '// another\n')],
  ['a new file', (nested) => writeFileSync(join(nested, 'scripts', 'new.mjs'), '// another\n')],
  ['a committed file that differs', (nested) => {
    writeFileSync(join(nested, 'scripts', 'tool.mjs'), '// another\n');
    commitAll(nested);
  }],
];
const keyFor = (root, aliasPaths) => verifyPolicyKey({}, {
  root, aliasInputs: aliasPolicyInputs({ root, aliasPaths }), verifier: captureVerifierIdentity({ root }),
});

describe('a result is not reused across a nested repository', () => {
  it('is keyed when neither checkout holds one', () => {
    const root = checkout('tooling');
    checkout('sibling');
    expect(captureVerifierIdentity({ root }).scriptsClean).toBe(true);
    expect(aliasPolicyInputs({ root, aliasPaths: ['../sibling'] })).toHaveLength(1);
    expect(keyFor(root, ['../sibling'])).toMatch(/^[0-9a-f]{64}$/);
  });

  it.each(KINDS)('under scripts/ of the tooling, with %s', (_name, change) => {
    const root = checkout('tooling', 'scripts/nested');
    change(join(root, 'scripts', 'nested'));
    expect(captureVerifierIdentity({ root }).scriptsClean).toBe(false);
    expect(keyFor(root, [])).toBeNull();
  });

  it.each(KINDS)('in a sibling checkout, with %s', (_name, change) => {
    const root = checkout('tooling');
    const sibling = checkout('sibling', 'nested');
    change(join(sibling, 'nested'));
    expect(aliasPolicyInputs({ root, aliasPaths: ['../sibling'] })).toBeNull();
    expect(keyFor(root, ['../sibling'])).toBeNull();
  });
});
