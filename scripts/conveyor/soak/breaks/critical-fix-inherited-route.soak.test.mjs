/** @repo-scanning-test scope=files — source inputs are injected into a private fixture tree. */
import { expect, it } from 'vitest';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import source from '../../reconcile-fix-dispatch.mjs?raw';
import { scanScope } from '../../../lib/repo-scan-tests.mjs';
import b from './critical-fix-inherited-route.mjs';
import { defineBreakTest } from '../define-break-test.mjs';

defineBreakTest(b);

const fixture = (source, run) => {
  const root = mkdtempSync(join(tmpdir(), 'critical-fix-presence-'));
  try {
    mkdirSync(join(root, 'scripts/conveyor'), { recursive: true });
    writeFileSync(join(root, 'scripts/conveyor/reconcile-fix-dispatch.mjs'), source);
    run(root);
  } finally { rmSync(root, { recursive: true, force: true }); }
};
it('T7: detects the kept PR #5382 fix by its scenario entry points', () => {
  const scope = scanScope();
  if (!scope || scope.has('scripts/conveyor/reconcile-fix-dispatch.mjs')) {
    fixture(source, root => expect(b.fixPresent(root)).toBe(true));
  }
});
it('T8: missing either scenario entry point is not a present fix', () => {
  for (const text of ['', 'export function dispatchFix() {}', 'export function launchTableFor() {}']) {
    fixture(text, root => expect(b.fixPresent(root)).toBe(false));
  }
});
