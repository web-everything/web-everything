// @vitest-environment node
// R830/R823: these tracked sources used to trip the Forge bundle credential scan (28 fallbacks per 30 min). They are
// fixed at the source (no allow-list): code that only talks ABOUT keys, and fixtures that spell a token in one literal.
// Fixed-source contract test; dependency imports select it via vitest related (see DEFERRED_SCAN_TESTS).
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import ghAppShim from '../../lib/gh-app-shim.mjs?raw';
import reviewDaemonTest from '../../../skills-src/conveyor/__tests__/review-daemon.test.mjs?raw';
import gitBundleTransportTest from './git-bundle-transport.test.mjs?raw';
import drainQueueSafetyTest from '../../lib/__tests__/drain-queue-safety.test.mjs?raw';
import drainMergeStrategyTest from '../../lib/__tests__/drain-merge-strategy.test.mjs?raw';
import daemonRebuildTest from '../../lib/__tests__/daemon-rebuild-overlay-main-sync.test.mjs?raw';
import heavyAdmissionTest from './heavy-admission.test.mjs?raw';
import standardsRules from '../../check-standards-rules.mjs?raw';
import { credentialBufferFinding, credentialContentFinding } from '../forge-exec-manifest.mjs';
import contractSource from './bundle-scan-tracked-sources-clean.test.mjs?raw';
import { buildReverseImportGraph, selectRelatedTests } from '../../lib/related-test-selection.mjs';

const FILES = [
  'scripts/lib/gh-app-shim.mjs',
  'skills-src/conveyor/__tests__/review-daemon.test.mjs',
  'scripts/readiness/__tests__/git-bundle-transport.test.mjs',
  'scripts/lib/__tests__/drain-queue-safety.test.mjs',
  'scripts/lib/__tests__/drain-merge-strategy.test.mjs',
  'scripts/lib/__tests__/daemon-rebuild-overlay-main-sync.test.mjs',
  'scripts/readiness/__tests__/heavy-admission.test.mjs',
  'scripts/check-standards-rules.mjs',
];
const SOURCES = [ghAppShim, reviewDaemonTest, gitBundleTransportTest, drainQueueSafetyTest,
  drainMergeStrategyTest, daemonRebuildTest, heavyAdmissionTest, standardsRules];
let root;
beforeAll(() => {
  root = mkdtempSync(join(tmpdir(), 'bundle-scan-tracked-sources-'));
  for (const [index, file] of FILES.entries()) {
    const path = join(root, file);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, SOURCES[index]);
  }
});
afterAll(() => { if (root) rmSync(root, { recursive: true, force: true }); });

describe('deferred bundle credential contract selection', () => {
  it('selects bundle-scan-tracked-sources-clean for every source and scanner dependency', () => {
    const test = 'scripts/readiness/__tests__/bundle-scan-tracked-sources-clean.test.mjs';
    const dependencies = [...FILES, 'scripts/readiness/forge-exec-manifest.mjs'];
    // Only the contract's real imports can create edges. Dependency contents are deliberately empty:
    // a transitive path or a literal-reference fallback must not hide a missing direct import.
    const reverse = buildReverseImportGraph({
      files: [test, ...dependencies],
      readFile: file => file === test ? contractSource : '',
    });
    for (const dependency of dependencies) {
      const selection = selectRelatedTests({
        changedFiles: [dependency], reverse, maxTests: 10, maxDepth: 1,
      });
      expect(selection.tests, dependency).toContain(test);
    }
  });
});

describe('tracked sources that handle or fake credentials pass the bundle scan with no allow-list', () => {
  for (const file of FILES) {
    it(file, () => {
      const content = readFileSync(join(root, file));
      expect(credentialBufferFinding(content)).toBeNull();
      expect(credentialContentFinding(Buffer.from(file), content)).toBeNull();
    });
  }
  it('a key pasted into check-standards-rules.mjs is still refused', () => {
    const file = 'scripts/check-standards-rules.mjs';
    const label = ['PRIVATE', 'KEY'].join(' ');
    const key = `\n// ${'-'.repeat(5)}BEGIN ${label}${'-'.repeat(5)}\n// ${'A'.repeat(64)}\n// ${'-'.repeat(5)}END ${label}${'-'.repeat(5)}\n`;
    const content = Buffer.concat([readFileSync(join(root, file)), Buffer.from(key)]);
    expect(credentialBufferFinding(content)).not.toBeNull();
    expect(credentialContentFinding(Buffer.from(file), content)).not.toBeNull();
  });
});
