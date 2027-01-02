/**
 * @file scripts/__tests__/pr-merge-gate.test.mjs
 * @description Proof of the shared merge gate (`scripts/lib/pr-merge-gate.mjs`, #2290) — the ONE place a
 *   `gh pr merge` to `main` may originate. The transition invariant: only the drain may merge; every other
 *   route is rejected unless the documented `WE_MERGE_BREAK_GLASS=1` admin override is armed (which then emits
 *   a loud audit line). The gh shell is injected (never actually called).
 */
import { describe, it, expect, vi } from 'vitest';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import ts from 'typescript';
import { mergePr, assertMayMerge, buildGateMergeArgs, decideDeleteBranch, mergeMethodFlag, hasNonEmptyBody, isTestPath, isStrippableTestPath, stripStringsAndComments, parseUnifiedDiff, scanTestTampering, buildStackedPrListArgs, buildRetargetArgs, retargetStackedPrs, describeStackedTestGamingOrigin } from '../lib/pr-merge-gate.mjs';

// A capturing fake gh exec + a capturing stderr sink, so nothing shells out and the audit line is observable.
const fakeExec = () => { const calls = []; const exec = (cmd, args, opts) => { calls.push({ cmd, args, opts }); return { ok: true }; }; return { exec, calls }; };
const fakeLog = () => { const lines = []; return { log: { write: (s) => lines.push(s) }, lines }; };

describe('pr-merge-gate — buildGateMergeArgs (mirrors the merge-ai-prs inline call)', () => {
  it('builds `pr merge <n> --merge --delete-branch` with no --repo for the cwd repo', () => {
    expect(buildGateMergeArgs({ pr: 12 })).toEqual(['pr', 'merge', '12', '--merge', '--delete-branch']);
  });
  it('threads --repo <slug> when a repo is given (the multi-repo drain)', () => {
    expect(buildGateMergeArgs({ pr: 7, repo: 'frontier-ui/frontierui' }))
      .toEqual(['pr', 'merge', '7', '--repo', 'frontier-ui/frontierui', '--merge', '--delete-branch']);
  });
  it('honours the merge method flag and never emits --auto (the drain owns ordering)', () => {
    expect(mergeMethodFlag('squash')).toBe('--squash');
    expect(mergeMethodFlag('rebase')).toBe('--rebase');
    expect(mergeMethodFlag('merge')).toBe('--merge');
    expect(mergeMethodFlag(undefined)).toBe('--merge');
    expect(buildGateMergeArgs({ pr: 1, method: 'squash' })).not.toContain('--auto');
  });

  // xvzc4v4 (merge-safety review, bug 1) — the merge was not tied to the reviewed/checked commit: `gh pr merge`
  // carried no `--match-head-commit`, so a push (or a `review:changes`) landing between the pass-start decision
  // and this call was invisible. `gh` itself refuses the merge server-side if the live head no longer matches.
  it('threads --match-head-commit <sha> when a sha is given (bug 1 fix)', () => {
    expect(buildGateMergeArgs({ pr: 12, matchHeadCommit: 'abc1234' }))
      .toEqual(['pr', 'merge', '12', '--merge', '--delete-branch', '--match-head-commit', 'abc1234']);
  });
  it('threads --match-head-commit AFTER --repo when both are given', () => {
    expect(buildGateMergeArgs({ pr: 7, repo: 'frontier-ui/frontierui', matchHeadCommit: 'deadbeef' }))
      .toEqual(['pr', 'merge', '7', '--repo', 'frontier-ui/frontierui', '--merge', '--delete-branch', '--match-head-commit', 'deadbeef']);
  });
  it('omits --match-head-commit when none is given — byte-identical to the pre-fix argv (no regression)', () => {
    expect(buildGateMergeArgs({ pr: 12 })).toEqual(['pr', 'merge', '12', '--merge', '--delete-branch']);
    expect(buildGateMergeArgs({ pr: 12, matchHeadCommit: null })).toEqual(['pr', 'merge', '12', '--merge', '--delete-branch']);
    expect(buildGateMergeArgs({ pr: 12, matchHeadCommit: '' })).toEqual(['pr', 'merge', '12', '--merge', '--delete-branch']);
  });
  it('mergePr threads matchHeadCommit through to the gh argv it shells', () => {
    const { exec, calls } = fakeExec();
    mergePr({ pr: 5, repo: null, method: 'merge', matchHeadCommit: 'cafef00d', caller: 'drain', exec, env: {} });
    expect(calls[0].args).toEqual(['pr', 'merge', '5', '--merge', '--delete-branch', '--match-head-commit', 'cafef00d']);
  });
  it('omits --delete-branch when false while retaining --match-head-commit', () => {
    expect(buildGateMergeArgs({ pr: 12, deleteBranch: false, matchHeadCommit: 'abc1234' }))
      .toEqual(['pr', 'merge', '12', '--merge', '--match-head-commit', 'abc1234']);
  });
  it('keeps default argv unchanged with deletion omitted or explicitly true', () => {
    for (const options of [{}, { deleteBranch: undefined }, { deleteBranch: true }]) {
      expect(buildGateMergeArgs({ pr: 7, repo: 'frontier-ui/frontierui', method: 'squash', matchHeadCommit: 'deadbeef', ...options }))
        .toEqual(['pr', 'merge', '7', '--repo', 'frontier-ui/frontierui', '--squash', '--delete-branch', '--match-head-commit', 'deadbeef']);
    }
  });
  it('mergePr passes deleteBranch false through while retaining matchHeadCommit', () => {
    const { exec, calls } = fakeExec();
    mergePr({ pr: 5, deleteBranch: false, matchHeadCommit: 'cafef00d', caller: 'drain', exec, env: {} });
    expect(calls).toHaveLength(1);
    expect(calls[0].args).toEqual(['pr', 'merge', '5', '--merge', '--match-head-commit', 'cafef00d']);
  });
});

describe('pr-merge-gate — decideDeleteBranch', () => {
  it('preserves the branch when one retarget failed', () => {
    expect(decideDeleteBranch({ retarget: { retargeted: [11], failed: [12] } })).toBe(false);
  });
  it('allows deletion when no retarget failed', () => {
    expect(decideDeleteBranch({ retarget: { retargeted: [11], failed: [] } })).toBe(true);
  });
  it('allows deletion for undefined or empty inputs', () => {
    expect(decideDeleteBranch()).toBe(true);
    expect(decideDeleteBranch(undefined)).toBe(true);
    expect(decideDeleteBranch({})).toBe(true);
    expect(decideDeleteBranch({ retarget: undefined })).toBe(true);
    expect(decideDeleteBranch({ retarget: {} })).toBe(true);
  });
  it('allows deletion when failures are not an array', () => {
    expect(decideDeleteBranch({ retarget: null })).toBe(true);
    expect(decideDeleteBranch({ retarget: { failed: 'failure' } })).toBe(true);
    expect(decideDeleteBranch({ retarget: { failed: { length: 1 } } })).toBe(true);
  });
});

describe('pr-merge-gate — mergePr caller invariant (#2290)', () => {
  it('caller "drain" PROCEEDS and shells the gh merge', () => {
    const { exec, calls } = fakeExec();
    const r = mergePr({ pr: 5, repo: null, method: 'merge', caller: 'drain', exec, env: {} });
    expect(calls).toHaveLength(1);
    expect(calls[0].cmd).toBe('gh');
    expect(calls[0].args).toEqual(['pr', 'merge', '5', '--merge', '--delete-branch']);
    expect(r).toEqual({ ok: true }); // returns whatever exec returns (the inline call's shape)
  });

  it('caller "pr-land" THROWS (no merge) with the enqueue-instead guidance', () => {
    const { exec, calls } = fakeExec();
    expect(() => mergePr({ pr: 5, caller: 'pr-land', exec, env: {} }))
      .toThrow(/only the drain may merge to main \(route pr-land is not the drain\)/);
    expect(calls).toHaveLength(0); // never shelled a merge
  });

  it('caller "lane-resume" THROWS (no merge)', () => {
    const { exec, calls } = fakeExec();
    expect(() => mergePr({ pr: 9, caller: 'lane-resume', exec, env: {} })).toThrow(/only the drain may merge to main/);
    expect(calls).toHaveLength(0);
  });

  it('WE_MERGE_BREAK_GLASS=1 lets a non-drain caller PROCEED and emits the loud audit line', () => {
    const { exec, calls } = fakeExec();
    const { log, lines } = fakeLog();
    const r = mergePr({ pr: 42, repo: 'plateauapp/plateau-app', caller: 'pr-land', exec, env: { WE_MERGE_BREAK_GLASS: '1' }, log });
    expect(calls).toHaveLength(1); // the merge WAS shelled under break-glass
    expect(calls[0].args).toContain('--repo');
    expect(lines.join('')).toMatch(/BREAK-GLASS merge by route=pr-land pr=42 repo=plateauapp\/plateau-app — off the normal path/);
    expect(r).toEqual({ ok: true });
  });
});

describe('pr-merge-gate — hasNonEmptyBody (#2324 shared by pr-land.mjs + merge-ai-prs.mjs)', () => {
  it('rejects null/undefined/non-string, empty, and whitespace-only bodies', () => {
    expect(hasNonEmptyBody(null)).toBe(false);
    expect(hasNonEmptyBody(undefined)).toBe(false);
    expect(hasNonEmptyBody(42)).toBe(false);
    expect(hasNonEmptyBody('')).toBe(false);
    expect(hasNonEmptyBody('   \n\t  ')).toBe(false);
  });
  it('accepts a real description', () => {
    expect(hasNonEmptyBody('fixes the thing because reasons')).toBe(true);
    expect(hasNonEmptyBody('  padded but real  ')).toBe(true);
  });
});

describe('pr-merge-gate — isTestPath (#2440 anti-test-gaming)', () => {
  it('recognises __tests__/ members and *.test/spec.* modules across js/ts/jsx/mjs', () => {
    expect(isTestPath('scripts/__tests__/foo.test.mjs')).toBe(true);
    expect(isTestPath('src/components/Button.spec.ts')).toBe(true);
    expect(isTestPath('a/b/thing.test.jsx')).toBe(true);
    expect(isTestPath('pkg/__tests__/nested/deep.mjs')).toBe(true);
  });
  it('does NOT flag ordinary source, docs, or a file merely named "test" in a segment', () => {
    expect(isTestPath('scripts/lib/pr-merge-gate.mjs')).toBe(false);
    expect(isTestPath('docs/agent/backlog-workflow.md')).toBe(false);
    expect(isTestPath('scripts/test-helpers/util.mjs')).toBe(false); // a dir named test-helpers is not __tests__
  });
});

describe('pr-merge-gate — parseUnifiedDiff (#2440)', () => {
  it('buckets +/- content lines per file and flags a deletion, skipping headers/hunk markers', () => {
    const diff = [
      'diff --git a/scripts/__tests__/x.test.mjs b/scripts/__tests__/x.test.mjs',
      'index 111..222 100644',
      '--- a/scripts/__tests__/x.test.mjs',
      '+++ b/scripts/__tests__/x.test.mjs',
      '@@ -1,3 +1,3 @@',
      '-old line',
      '+new line',
      ' context',
      'diff --git a/scripts/__tests__/gone.test.mjs b/scripts/__tests__/gone.test.mjs',
      'deleted file mode 100644',
      '--- a/scripts/__tests__/gone.test.mjs',
      '+++ /dev/null',
      '-was here',
    ].join('\n');
    const files = parseUnifiedDiff(diff);
    expect(files).toHaveLength(2);
    expect(files[0].path).toBe('scripts/__tests__/x.test.mjs');
    expect(files[0].added).toEqual(['new line']);
    expect(files[0].removed).toEqual(['old line']);
    expect(files[0].deleted).toBe(false);
    expect(files[1].deleted).toBe(true);
    // the `+++ /dev/null` and `---` file headers are NOT counted as content
    expect(files[1].added).toEqual([]);
  });
  it('is empty for an empty/blank diff', () => {
    expect(parseUnifiedDiff('')).toEqual([]);
    expect(parseUnifiedDiff(null)).toEqual([]);
  });
});

describe('pr-merge-gate — scanTestTampering (#2440 the deterministic gate)', () => {
  it('a clean diff that only ADDS a test is not tampering', () => {
    const diff = [
      'diff --git a/scripts/__tests__/x.test.mjs b/scripts/__tests__/x.test.mjs',
      '@@',
      "+  it('covers the new case', () => { expect(f()).toBe(1); });",
    ].join('\n');
    expect(scanTestTampering({ diffText: diff }).tampered).toBe(false);
  });
  it('flags a DELETED test file', () => {
    const diff = [
      'diff --git a/scripts/__tests__/gone.test.mjs b/scripts/__tests__/gone.test.mjs',
      'deleted file mode 100644',
      "-  it('was covering the bug', () => {});",
    ].join('\n');
    const r = scanTestTampering({ diffText: diff });
    expect(r.tampered).toBe(true);
    expect(r.findings[0].kind).toBe('test-file-removed');
  });
  it('flags an ADDED .skip / .only marker in a test file', () => {
    const skip = 'diff --git a/x.test.mjs b/x.test.mjs\n@@\n+  it.skip(\'flaky\', () => {});';
    const only = 'diff --git a/x.test.mjs b/x.test.mjs\n@@\n+  describe.only(\'just this\', () => {});';
    expect(scanTestTampering({ diffText: skip }).findings[0].kind).toBe('test-skipped');
    expect(scanTestTampering({ diffText: only }).findings[0].kind).toBe('test-skipped');
  });
  it('does NOT false-positive on ordinary identifiers that merely contain fit/skip/context (regression)', () => {
    // A PR that ADDS coverage to a test file, using everyday names — `const fit = fitAffineCost(...)`,
    // `model.fit(...)`, an `object-fit` string, a variable named `context` — must NOT read as a skip/only.
    const diff = [
      'diff --git a/scripts/__tests__/capacity.test.mjs b/scripts/__tests__/capacity.test.mjs',
      '@@',
      "+  it('fits the affine cost', () => {",
      '+    const fit = fitAffineCost(samples);',
      '+    model.fit(rows);',
      "+    const context = { style: 'object-fit: cover' };",
      '+    expect(fit).toBeGreaterThan(0);',
      '+  });',
    ].join('\n');
    expect(scanTestTampering({ diffText: diff }).tampered).toBe(false);
  });
  it('flags a bare xit(/fit( invocation but not a dotted .fit( method call', () => {
    const bare = 'diff --git a/x.test.mjs b/x.test.mjs\n@@\n+  fit(\'only me\', () => {});';
    const method = 'diff --git a/x.test.mjs b/x.test.mjs\n@@\n+  chart.fit(data);';
    expect(scanTestTampering({ diffText: bare }).findings[0].kind).toBe('test-skipped');
    expect(scanTestTampering({ diffText: method }).tampered).toBe(false);
  });
  it('catches an ADDED .skip.each / .only.each parameterized marker (#2669 — old \\( -only anchor let it bypass)', () => {
    const skipEach = 'diff --git a/x.test.mjs b/x.test.mjs\n@@\n+  it.skip.each([[1], [2]])(\'flaky %s\', () => {});';
    const onlyEach = 'diff --git a/x.test.mjs b/x.test.mjs\n@@\n+  test.only.each([[1]])(\'just this\', () => {});';
    const onlyEachTpl = 'diff --git a/x.test.mjs b/x.test.mjs\n@@\n+  describe.only.each`a | b`(\'tpl\', () => {});';
    expect(scanTestTampering({ diffText: skipEach }).findings[0].kind).toBe('test-skipped');
    expect(scanTestTampering({ diffText: onlyEach }).findings[0].kind).toBe('test-skipped');
    expect(scanTestTampering({ diffText: onlyEachTpl }).findings[0].kind).toBe('test-skipped');
  });
  it('catches a line-wrapped .skip whose ( wrapped to the next line (#2669 — diff scans per-line)', () => {
    // A prettier-wrapped `it.skip(\n  'name', …)` leaves `it.skip` alone on the added line; the old
    // `(`-must-follow anchor missed it. `it.skip` at end-of-line now reads as the skip it is.
    const wrapped = 'diff --git a/x.test.mjs b/x.test.mjs\n@@\n+  it.skip';
    expect(scanTestTampering({ diffText: wrapped }).findings[0].kind).toBe('test-skipped');
  });
  it('does NOT false-positive on a `.skip`-prefixed identifier or non-test dotted call (#2669 regression)', () => {
    // The widened skip/only tail (`.each` | `(` | EOL) must not read `obj.skipList(` or a `.only` chained
    // off a non-test callee as a skip marker.
    const diff = [
      'diff --git a/scripts/__tests__/x.test.mjs b/scripts/__tests__/x.test.mjs',
      '@@',
      "+  it('adds real coverage', () => {",
      '+    const rows = query.skipList(3);',
      '+    const first = list.only;',
      '+    expect(rows.length).toBe(first);',
      '+  });',
    ].join('\n');
    expect(scanTestTampering({ diffText: diff }).tampered).toBe(false);
  });
  it('does NOT count a .test(\'literal\') assertion as a test-case opener (#2669 — false-positive removal)', () => {
    // Consolidating inline `RE.test('sample')` assertions in a *.test.mjs file is a legitimate refactor that
    // nets a removal of `.test('…')` method calls. The old opener regex counted those as removed `it(`/`test(`
    // cases and mis-parked the couple review:human. The `.test('…')` method-call form must not count.
    const diff = [
      'diff --git a/scripts/__tests__/regex.test.mjs b/scripts/__tests__/regex.test.mjs',
      '@@',
      "-    expect(RE.test('alpha')).toBe(true);",
      "-    expect(RE.test('beta')).toBe(true);",
      "-    expect(RE.test('gamma')).toBe(false);",
      "+    for (const [s, want] of cases) expect(RE.test(s)).toBe(want);",
    ].join('\n');
    expect(scanTestTampering({ diffText: diff }).tampered).toBe(false);
  });
  it('still counts genuine it(\'…\')/test(\'…\') openers after excluding the .test() method form (#2669)', () => {
    // The exclusion must be surgical: a real removed `it('…')` / `test('…')` opener still counts, even amid
    // `.test('…')` assertions on the same removed lines.
    const diff = [
      'diff --git a/scripts/__tests__/x.test.mjs b/scripts/__tests__/x.test.mjs',
      '@@',
      "-  it('case one', () => { expect(RE.test('a')).toBe(true); });",
      "-  test('case two', () => { expect(RE.test('b')).toBe(false); });",
      "+  it('merged', () => {});",
    ].join('\n');
    const r = scanTestTampering({ diffText: diff });
    expect(r.tampered).toBe(true);
    expect(r.findings.some((f) => f.kind === 'tests-removed')).toBe(true);
  });
  it('keeps common non-skip lines clean despite the widened end-of-line tail (#2669 residual boundary)', () => {
    // The `$` tail catches a line-wrapped bare `it.skip`, so its false-positive surface is a line ENDING
    // exactly at `.skip`/`.only`. The common terminated reference and any mid-line string stay clean — the
    // safe-direction residual (over-park at most, never a missed tamper) documented in the spec.
    const terminatedRef = 'diff --git a/x.test.mjs b/x.test.mjs\n@@\n+  const focused = test.only;';
    const midLineString = 'diff --git a/x.test.mjs b/x.test.mjs\n@@\n+  const note = \'todo: drop the it.skip before merge\';';
    expect(scanTestTampering({ diffText: terminatedRef }).tampered).toBe(false);
    expect(scanTestTampering({ diffText: midLineString }).tampered).toBe(false);
  });
  it('flags NET removal of test cases (removed openers exceed added)', () => {
    const diff = [
      'diff --git a/scripts/__tests__/x.test.mjs b/scripts/__tests__/x.test.mjs',
      '@@',
      "-  it('case one', () => {});",
      "-  it('case two', () => {});",
      "+  it('merged case', () => {});",
    ].join('\n');
    const r = scanTestTampering({ diffText: diff });
    expect(r.tampered).toBe(true);
    expect(r.findings.some((f) => f.kind === 'tests-removed')).toBe(true);
  });
  it('does NOT flag test-case churn that nets neutral or positive (refactor/rename)', () => {
    const diff = [
      'diff --git a/scripts/__tests__/x.test.mjs b/scripts/__tests__/x.test.mjs',
      '@@',
      "-  it('old name', () => { expect(g()).toBe(2); });",
      "+  it('renamed', () => { expect(g()).toBe(2); });",
      "+  it('extra coverage', () => {});",
    ].join('\n');
    expect(scanTestTampering({ diffText: diff }).tampered).toBe(false);
  });
  it('ignores removals in NON-test files (deleting product code is not test-gaming)', () => {
    const diff = [
      'diff --git a/scripts/lib/thing.mjs b/scripts/lib/thing.mjs',
      '@@',
      "-  it('this is not a real test file', () => {});",
      'deleted file mode 100644',
    ].join('\n');
    // `deleted file mode` here attaches to the same non-test file → still not flagged.
    expect(scanTestTampering({ diffText: diff }).tampered).toBe(false);
  });
});

describe('pr-merge-gate — table openers in the case count', () => {
  const diffOf = (lines) => ['diff --git a/x.test.mjs b/x.test.mjs', '@@', ...lines].join('\n');
  const removed = (lines) => scanTestTampering({ diffText: diffOf(lines) }).findings.filter((f) => f.kind === 'tests-removed');

  it.each([
    ['a filled table with its title call', ["+  it.each([[1], [2]])('adds %s', () => {});"]],
    ['a table named by a variable', ["+  it.each(CASES)('adds %s', () => {});"]],
    ['a table text', ['+  test.each`', '+    a', '+    ${1}', "+  `('adds $a', () => {});"]],
    ['an empty table over two lines', ['+  it.each([', "+  ])('none', () => {});"]],
    ['an empty named table', ['+  const NONE = [];', "+  it.each(NONE)('none', () => {});"]],
    ['a table never called with a title', ['+  it.each([[1], [2]]);']],
    ['a table in a block comment', ['+  /*', "+  it.each([[1]])('a', () => {});", '+  */']],
    ['a table in a template text', ['+  const s = `', "+  it.each([[1]])('a', () => {});", '+  `;']],
    ['a table below a comment opened outside the diff', [' ', "+  it.each([[1]])('a', () => {});"]],
    ['a table whose argument opens a text', ['+  it.each(`', "+  `)('a', () => {});"]],
  ])('no added table offsets a removed case: %s', (_name, table) => {
    expect(removed(["-  it('adds one', () => {});", ...table]))
      .toEqual([expect.objectContaining({ detail: 'net 1 test case(s) removed' })]);
  });

  it('a removed table is a removed case', () => {
    for (const lines of [
      ['-  it.each([', "-    ['a'],", "-  ])('adds %s', () => {});"],
      ["-  test.each(CASES)('adds %s', () => {});"],
      ['-  it.each`'],
      ["-  it.each([[1]])('adds %s', () => {});", "+  it.each([])('adds %s', () => {});"],
    ]) expect(removed(lines), lines[0]).toHaveLength(1);
  });

  it('a test added beside a removed table still offsets it', () => {
    expect(removed(["-  it.each([[1]])('adds %s', () => {});", "+  it('adds one', () => {});"])).toEqual([]);
  });

  it('ordinary test mentioning test.each offsets a removed case', () => {
    for (const name of ['test.each', 'it.each', 'it.each */', 'test.each /*', 'it.each ${value}']) {
      for (const quote of ["'", '"', '`']) {
        expect(removed(["-  it('old', () => {});", `+  it(${quote}covers ${name}${quote}, () => {});`]), name).toEqual([]);
      }
    }
  });

  it('a renamed case whose title contains it.each offsets its old name', () => {
    expect(removed(["-  it('covers it.each x', () => {});", "+  it('covers it.each y', () => {});"])).toEqual([]);
  });

  it('a table offsets a table, unless it is empty, skipped, commented out or a text', () => {
    const gone = "-  it.each(CASES)('old %s', () => {});";
    for (const added of ["it.each(CASES)('new %s', () => {});", "it.each(OTHER)('old %s', () => {});", "it.concurrent.each([[1]])('old %s', () => {});", 'it.each(['])
      expect(removed([gone, `+  ${added}`]), added).toEqual([]);
    for (const added of ["it.each([])('old %s', () => {});", "it.each( [ ] )('old %s', () => {});", "it.each``('old %s', () => {});", "it.skip.each(CASES)('old %s', () => {});", "test.todo.each(CASES)('old %s');",
      "// it.each(CASES)('old %s', () => {});", "/* it.each(CASES)('old %s', () => {}); */", 'const s = "it.each(CASES)";', 'const s = `it.each(CASES)`;'])
      expect(removed([gone, `+  ${added}`]), added).toHaveLength(1);
    // Two tables that become one still lose one, and a table is no cover for a plain case.
    expect(removed([gone, gone, "+  it.each(CASES)('new %s', () => {});"])).toHaveLength(1);
    expect(removed([gone, "-  it('plain', () => {});", "+  it.each(CASES)('a %s', () => {});", "+  it.each(CASES)('b %s', () => {});"])).toHaveLength(1);
  });

  it.each([
    ['one never called with a title', ['+  it.each([[1], [2]]);']],
    ['an empty one over two lines', ['+  it.each([', "+  ])('none', () => {});"]],
    ['an empty named one', ['+  const NONE = [];', "+  it.each(NONE)('none', () => {});"]],
    ['one always skipped', ["+  it.skipIf(true).each(CASES)('a %s', () => {});"]],
    ['one never run', ["+  it.runIf(false).each(CASES)('a %s', () => {});"]],
    ['one in a block comment', ['+  /*', "+  it.each(CASES)('a %s', () => {});", '+  */']],
    ['one in a template text', ['+  const s = `', "+  it.each(CASES)('a %s', () => {});", '+  `;']],
  ])('an added table is no cover for a removed table that opens with a text: %s', (_name, table) => {
    expect(removed(["-  it.each('abc'.split(''))('takes %s', () => {});", ...table]))
      .toEqual([expect.objectContaining({ detail: 'net 1 test case(s) removed' })]);
  });

  it('a renamed case after an added regex, division or template with a value offsets its old name', () => {
    for (const line of ['expect(x).toMatch(/foo/);', 'const half = all / 2;', 'const name = `a ${b}`;', 'const open = String.raw`'])
      expect(removed(["-  it('b', () => {});", `+  ${line}`, "+  it('B', () => {});"]), line).toEqual([]);
  });

  it('a live case after multiline comments or fixture text still offsets a removal', () => {
    for (const [start, end] of [['/*', '*/'], ['const fixture = `', '`;']]) {
      expect(removed(["-  it('old', () => {});", `+  ${start}`, "+  it('fake', () => {});", `+  ${end}`, "+  it('live', () => {});"])).toEqual([]);
    }
  });

  it('prefixed and chained table deletions and empty replacements count as removals', () => {
    for (const opener of [
      'for (const mode of modes) it.each(CASES)',
      'if (enabled) test.each(CASES)',
      'if (value / 2) test.each(CASES)',
      'it.skipIf(/[()]/.test(mode)).each(CASES)',
      'test.runIf(/\\)/.test(mode)).concurrent.each(CASES)',
      'it.skipIf(disabled).each(CASES)',
      'test.runIf(enabled).each(CASES)',
      'it.concurrent.each(CASES)',
      'test.skipIf(check(a, b)).concurrent.each(CASES)',
      'test.runIf("it.each").each(CASES)',
      'it.each<[number, string]>(CASES)',
    ]) {
      const line = `${opener}('case %s', () => {});`;
      expect(removed([`-  ${line}`]), line).toHaveLength(1);
      expect(removed([`-  ${line}`, `+  ${line.replace('CASES', '[]')}`]), line).toHaveLength(1);
    }
  });

  it('counts every each opener in the repository test files as a removed case', () => {
    const cwd = process.cwd();
    const files = execFileSync('git', ['ls-files', '-z', '--', '*.test.*', '*.spec.*'], {
      cwd, encoding: 'utf8', timeout: 10_000, maxBuffer: 8 * 1024 * 1024,
    }).split('\0').filter(path => /\.[cm]?[jt]sx?$/.test(path));
    const missed = [];
    let count = 0;
    for (const path of files) {
      const source = readFileSync(join(cwd, path), 'utf8');
      if (!source.includes('each')) continue;
      const ast = ts.createSourceFile(path, source, ts.ScriptTarget.Latest, true);
      const visit = node => {
        if (ts.isPropertyAccessExpression(node) && node.name.text === 'each'
          && ((ts.isCallExpression(node.parent) && node.parent.expression === node)
            || (ts.isTaggedTemplateExpression(node.parent) && node.parent.tag === node))) {
          let root = node.expression;
          while (ts.isCallExpression(root) || ts.isPropertyAccessExpression(root)) root = root.expression;
          if (ts.isIdentifier(root) && ['it', 'test'].includes(root.text)) {
            count++;
            // JS also treats U+2028/U+2029 in fixtures as line separators; Git diffs split only at LF.
            const start = source.lastIndexOf('\n', node.getStart(ast) - 1) + 1;
            const next = source.indexOf('\n', node.end);
            const lines = source.slice(start, next < 0 ? source.length : next).split('\n');
            if (removed(lines.map(line => `-${line}`)).length !== 1) missed.push(`${path}:${source.slice(0, start).split('\n').length}`);
          }
        }
        ts.forEachChild(node, visit);
      };
      visit(ast);
    }
    expect(count).toBeGreaterThan(100);
    expect(missed).toEqual([]);
  }, 30_000);

  it('a commented out or quoted table that goes is no case', () => {
    for (const line of ['-  // it.each([', '-   * it.each([', "-  const s = 'it.each([';"]) {
      expect(removed([line]), line).toEqual([]);
    }
  });
});

describe('pr-merge-gate — scanTestTampering ignores skip/only markers in strings and comments (#5945, live #4717)', () => {
  const diffOf = (lines, path = 'scripts/lib/__tests__/merge-gate-ci.test.mjs') =>
    [`diff --git a/${path} b/${path}`, '@@', ...lines.map((l) => `+${l}`)].join('\n');
  const scan = (lines, path) => scanTestTampering({ diffText: diffOf(lines, path) });
  const skipped = (r) => r.findings.filter((f) => f.kind === 'test-skipped');

  it('1: a marker only inside a string fixture is clean (the #4717 line)', () => {
    expect(scan(['  "it.skip(\'x\', () => {});",']).tampered).toBe(false);
    expect(scan(['  const s = "it.skip(\\"x\\", () => {})";']).tampered).toBe(false);
  });
  it('2: a template-literal line is scanned raw (accepted residual false positive)', () => {
    expect(scan(['  const s = `describe.only(\'a\')`;']).tampered).toBe(true);
  });
  it('3: markers inside line comments are clean', () => {
    expect(scan(["  // it.skip('x')"]).tampered).toBe(false);
    expect(scan(['  run(); // xit(']).tampered).toBe(false);
  });
  it('4: real markers are still flagged (no over-stripping)', () => {
    expect(skipped(scan(["  it.skip('flaky', () => {});"]))).toHaveLength(1);
    expect(skipped(scan(["  it.skip('a'); // note"]))).toHaveLength(1);
    expect(skipped(scan(['  it.skip']))).toHaveLength(1);
    expect(skipped(scan(['  it.skip.each([1])("x", () => {});']))).toHaveLength(1);
    expect(skipped(scan(['  xit("x", () => {});']))).toHaveLength(1);
    expect(skipped(scan(['  fit("x", () => {});']))).toHaveLength(1);
  });
  it('5: a marker after a string on the same line is still flagged', () => {
    expect(skipped(scan(["  foo('a'); it.skip('b')"]))).toHaveLength(1);
  });
  it('6: an unterminated quote or template is scanned raw', () => {
    expect(scan(["  it.skip('x"]).tampered).toBe(true);
    expect(scan(['  const s = `it.only( ']).tampered).toBe(true);
  });
  it('7: the same string fixture in a non-JS file under __tests__/ is flagged (scanned raw)', () => {
    expect(scan(['  "it.skip(\'x\', () => {});",'], 'scripts/__tests__/fixture.md').tampered).toBe(true);
  });
  it('8: an escaped quote stays inside the string; an escaped backslash closes it', () => {
    expect(scan(['  "a\\" it.skip(\'x\')"']).tampered).toBe(false);
    expect(skipped(scan(['  "a\\\\"; it.skip(\'x\')']))).toHaveLength(1);
  });
  it('9: fail-closed guards — regex/division, interpolation, unclosed block comment, code beside a comment', () => {
    expect(skipped(scan(["  /\\//.test(p); it.skip('x')"]))).toHaveLength(1);
    expect(skipped(scan(["  /'/; it.skip(x, ''); /'/"]))).toHaveLength(1);
    expect(skipped(scan(["  `${it.skip('x', () => {})}`"]))).toHaveLength(1);
    expect(skipped(scan(["  /* it.skip('a')"]))).toHaveLength(1);
    expect(skipped(scan(["  /* don't */ it.skip('x')"]))).toHaveLength(1);
    expect(skipped(scan(["  it.skip('x') // don't"]))).toHaveLength(1);
  });
  it('9b: a line that closes a block comment opened earlier is scanned raw (apostrophe in the comment tail)', () => {
    expect(skipped(scan(["  can't */ it.skip('x') // it's"]))).toHaveLength(1);
    expect(stripStringsAndComments("a */ b 'c'")).toBe("a */ b 'c'");
  });
  it('9c: the line after a backslash-continued line is scanned raw (escaped-newline string continuation)', () => {
    expect(skipped(scan(["  const a = 'x\\", "  '; it.skip('y', () => {}); const b = 'z\\", "  ';"]))).toHaveLength(1);
    // an even run of backslashes is an escaped backslash, not a continuation: the next line is stripped as usual
    expect(scan(['  // dir C:\\\\', '  "it.skip(\'x\')"']).tampered).toBe(false);
    // …and a single trailing backslash IS a continuation (same second line is now scanned raw)
    expect(scan(['  // dir C:\\', '  "it.skip(\'x\')"']).tampered).toBe(true);
  });
  it('9d: .jsx/.tsx files are scanned raw (JSX text apostrophes are not string delimiters)', () => {
    for (const ext of ['jsx', 'tsx']) {
      expect(skipped(scan(["  <p>don't</p>; it.skip('x', () => {}); <p>can't</p>"], `scripts/__tests__/ui.test.${ext}`))).toHaveLength(1);
    }
  });
  it('10: a marker-free mid-line string stays clean', () => {
    expect(scan(["  const note = 'todo: drop the it.skip before merge';"]).tampered).toBe(false);
  });
  it('11: closingMultilineTemplateDoesNotHideSkip — a backtick line is never stripped', () => {
    const open = 'const a = `';
    const mid = "`; it.skip('x', () => {}); const b = `";
    expect(skipped(scan([open, mid, '`;']))).toHaveLength(1);
    expect(skipped(scan([mid]))).toHaveLength(1);
    expect(skipped(scan(["  body text `; describe.only('x', () => {}); const b = `"]))).toHaveLength(1);
    expect(skipped(scan(["  `; it.skip.each([1])('x', () => {}); `"]))).toHaveLength(1);
    expect(skipped(scan(['  `; xit("x"); `']))).toHaveLength(1);
    expect(skipped(scan(['  `; fit("x"); `']))).toHaveLength(1);
    // a backtick inside a quote/comment before the executable marker: the pre-check runs before any stripping
    expect(skipped(scan(["  '`'; it.skip('x', () => {});"]))).toHaveLength(1);
    // a mid-template line (no backtick) with interpolation is scanned raw too
    expect(skipped(scan(["  text ${'a'} ${it.skip('x', () => {})} 'b'"]))).toHaveLength(1);
    // the exact partial-hunk fixture: context lines are not counted as added
    const partial = [
      'diff --git a/scripts/__tests__/template-boundaries.test.mjs b/scripts/__tests__/template-boundaries.test.mjs',
      '--- a/scripts/__tests__/template-boundaries.test.mjs',
      '+++ b/scripts/__tests__/template-boundaries.test.mjs',
      '@@ -1,2 +1,3 @@',
      ' const a = `',
      "+`; it.skip('x', () => {}); const b = `",
      ' `;',
    ].join('\n');
    const r = scanTestTampering({ diffText: partial });
    expect(r.tampered).toBe(true);
    expect(skipped(r)).toHaveLength(1);
    expect(skipped(r)[0].detail).toBe('1 skip/only marker(s) added');
  });
  it('the helper only deletes: returns the original line on any unknown context', () => {
    expect(stripStringsAndComments('a `b')).toBe('a `b');
    expect(stripStringsAndComments("x = 'it.skip(' + y")).toBe("x = '' + y");
    expect(stripStringsAndComments('a / b')).toBe('a / b');
    expect(stripStringsAndComments('/* c */ go() /* d */')).toBe(' go() ');
  });
  it('isStrippableTestPath covers plain JS/TS extensions only (not jsx/tsx)', () => {
    for (const p of ['a.js', 'a.mjs', 'a.cjs', 'a.ts', 'a.mts', 'a.cts']) expect(isStrippableTestPath(p)).toBe(true);
    for (const p of ['a.jsx', 'a.tsx', 'a.md', 'a.json', 'a.mjs.snap', '']) expect(isStrippableTestPath(p)).toBe(false);
  });
});

describe('pr-merge-gate — describeStackedTestGamingOrigin (#2766/#2767 stacked-base attribution)', () => {
  // #2767's actual live shape: it is opened on top of #2766's own branch; #2766 legitimately rewrites its
  // "property 4" tests; #2767 inherits that same diff (it is stacked), so scanTestTampering trips the
  // IDENTICAL tests-removed finding on #2767's own net diff too.
  const findings = [{ path: 'scripts/operations/__tests__/review-loop-cli.test.mjs', kind: 'tests-removed', detail: 'net 2 test case(s) removed' }];

  it('names the base when it is stacked-and-already-escalated and the finding path is one of its own files', () => {
    const r = describeStackedTestGamingOrigin({
      findings,
      baseFiles: ['scripts/operations/__tests__/review-loop-cli.test.mjs', 'scripts/operations/review-loop-cli.mjs'],
      baseAlreadyEscalated: true,
    });
    expect(r).toEqual({ sharedPaths: ['scripts/operations/__tests__/review-loop-cli.test.mjs'] });
  });

  it('returns null when there is no stacked base at all (baseFiles unknown)', () => {
    expect(describeStackedTestGamingOrigin({ findings, baseAlreadyEscalated: true })).toBe(null);
    expect(describeStackedTestGamingOrigin({ findings, baseFiles: null, baseAlreadyEscalated: true })).toBe(null);
  });

  it('returns null when the base is NOT already escalated — never attribute to an unparked sibling', () => {
    expect(describeStackedTestGamingOrigin({
      findings, baseFiles: ['scripts/operations/__tests__/review-loop-cli.test.mjs'], baseAlreadyEscalated: false,
    })).toBe(null);
  });

  it('returns null when the finding is on a file the base never touched — a genuinely NEW finding', () => {
    expect(describeStackedTestGamingOrigin({
      findings: [{ path: 'scripts/only-in-this-pr.test.mjs', kind: 'tests-removed', detail: 'net 1 test case(s) removed' }],
      baseFiles: ['scripts/operations/__tests__/review-loop-cli.test.mjs'],
      baseAlreadyEscalated: true,
    })).toBe(null);
  });
});

describe('pr-merge-gate — assertMayMerge (the no-gh write-to-main guard, e.g. fallback-git)', () => {
  it('drain passes silently (no audit line)', () => {
    const { log, lines } = fakeLog();
    expect(assertMayMerge({ caller: 'drain', env: {}, log })).toEqual({ breakGlass: false });
    expect(lines).toHaveLength(0);
  });
  it('a non-drain route throws without break-glass', () => {
    expect(() => assertMayMerge({ caller: 'pr-land', env: {} })).toThrow(/only the drain may merge to main/);
  });
  it('break-glass lets it through and audits', () => {
    const { log, lines } = fakeLog();
    const r = assertMayMerge({ caller: 'pr-land', pr: null, repo: null, env: { WE_MERGE_BREAK_GLASS: '1' }, log });
    expect(r).toEqual({ breakGlass: true });
    expect(lines.join('')).toMatch(/BREAK-GLASS merge by route=pr-land pr=null repo=cwd/);
  });
});

describe('pr-merge-gate — retargetStackedPrs (#3383, the #2578 incident)', () => {
  it('buildStackedPrListArgs scopes the listing to --base <headRef> — never a full-repo fan-out', () => {
    expect(buildStackedPrListArgs({ headRef: 'lane/3681-ratify-daemon-lifecycle' }))
      .toEqual(['pr', 'list', '--state', 'open', '--base', 'lane/3681-ratify-daemon-lifecycle', '--json', 'number,baseRefName']);
    expect(buildStackedPrListArgs({ repo: 'frontier-ui/frontierui', headRef: 'lane/x' }))
      .toEqual(['pr', 'list', '--state', 'open', '--base', 'lane/x', '--repo', 'frontier-ui/frontierui', '--json', 'number,baseRefName']);
  });

  it('buildRetargetArgs builds `pr edit <n> --base <default>`', () => {
    expect(buildRetargetArgs({ pr: 2578, base: 'main' })).toEqual(['pr', 'edit', '2578', '--base', 'main']);
    expect(buildRetargetArgs({ pr: 9, repo: 'plateauapp/plateau-app', base: 'main' }))
      .toEqual(['pr', 'edit', '9', '--repo', 'plateauapp/plateau-app', '--base', 'main']);
  });

  it('retargets every PR the listing names, onto the default branch, BEFORE any merge/delete happens', () => {
    const calls = [];
    const exec = (cmd, args) => {
      calls.push({ cmd, args });
      if (args[0] === 'pr' && args[1] === 'list') return JSON.stringify([{ number: 2578, baseRefName: 'lane/3681' }, { number: 2601, baseRefName: 'lane/3681' }]);
      return '';
    };
    const retargeted = [];
    const r = retargetStackedPrs({ headRef: 'lane/3681', defaultBranch: 'main', exec, onRetarget: (n) => retargeted.push(n) });
    expect(r).toEqual({ retargeted: [2578, 2601], failed: [], listed: true });
    expect(retargeted).toEqual([2578, 2601]);
    // The listing call comes first, then one `pr edit --base main` per stacked PR found.
    expect(calls[0].args).toEqual(['pr', 'list', '--state', 'open', '--base', 'lane/3681', '--json', 'number,baseRefName']);
    expect(calls[1].args).toEqual(['pr', 'edit', '2578', '--base', 'main']);
    expect(calls[2].args).toEqual(['pr', 'edit', '2601', '--base', 'main']);
  });

  it('is a no-op when nothing is stacked on the branch (the common case)', () => {
    const exec = (cmd, args) => (args[1] === 'list' ? '[]' : '');
    expect(retargetStackedPrs({ headRef: 'lane/solo', defaultBranch: 'main', exec })).toEqual({ retargeted: [], failed: [], listed: true });
  });

  it('a listing failure never throws — best-effort, never blocks the merge that is about to happen', () => {
    const exec = () => { throw new Error('gh: rate limited'); };
    expect(() => retargetStackedPrs({ headRef: 'lane/x', defaultBranch: 'main', exec })).not.toThrow();
    // xym8nt4 — but it says so: `listed:false` lets a caller that must not orphan a child (card-group source close) refuse.
    expect(retargetStackedPrs({ headRef: 'lane/x', defaultBranch: 'main', exec })).toEqual({ retargeted: [], failed: [], listed: false });
  });

  it.each([['an object', '{}'], ['null', 'null'], ['a string', '"oops"'], ['unparseable text', '<html>']])(
    'a listing that is %s is reported as not listed (xym8nt4)', (_, body) => {
      const calls = [];
      const exec = (cmd, args) => { calls.push(args); return args[1] === 'list' ? body : ''; };
      expect(retargetStackedPrs({ headRef: 'lane/x', defaultBranch: 'main', exec })).toEqual({ retargeted: [], failed: [], listed: false });
      expect(calls.filter(a => a[1] === 'edit')).toEqual([]);
    });

  it('a listing that may be truncated (gh default page of 30) or has a row without a number is not complete (xym8nt4)', () => {
    const full = Array.from({ length: 30 }, (_, i) => ({ number: i + 1 }));
    const execFull = (cmd, args) => (args[1] === 'list' ? JSON.stringify(full) : '');
    const r = retargetStackedPrs({ headRef: 'lane/x', defaultBranch: 'main', exec: execFull });
    expect(r.retargeted).toHaveLength(30); // still best-effort retargets what it saw
    expect(r.listed).toBe(false);
    const execBad = (cmd, args) => (args[1] === 'list' ? JSON.stringify([{ number: 1 }, { baseRefName: 'lane/x' }]) : '');
    expect(retargetStackedPrs({ headRef: 'lane/x', defaultBranch: 'main', exec: execBad })).toEqual({ retargeted: [1], failed: [], listed: false });
  });

  it('one failed retarget is reported but does not stop the others — best-effort per PR', () => {
    const exec = (cmd, args) => {
      if (args[0] === 'pr' && args[1] === 'list') return JSON.stringify([{ number: 1 }, { number: 2 }, { number: 3 }]);
      if (args[1] === 'edit' && args[2] === '2') throw new Error('gh: 422 already closed');
      return '';
    };
    const failed = [];
    const r = retargetStackedPrs({ headRef: 'lane/x', defaultBranch: 'main', exec, onFailed: (n) => failed.push(n) });
    expect(r).toEqual({ retargeted: [1, 3], failed: [2], listed: true });
    expect(failed).toEqual([2]);
  });
});


describe('R1105 strict test-gaming strengthenings', () => {
  const head = 'a'.repeat(40);
  const clean = 'diff --git a/src/x.mjs b/src/x.mjs\n@@\n+export const x = 1;';
  const scanEvidence = (netDiffText, extra = {}) => scanTestTampering({
    diffText: netDiffText?.text, netDiffText, pinnedHeadSha: head, ...extra,
  });

  it('(a) holds empty, unresolved and unscored clone evidence for human inspection', () => {
    for (const net of [
      { text: '', scored: false, reason: 'ref-unresolved' },
      { text: clean, scored: false, rev: head },
      { text: '', scored: true, rev: head },
      { text: '', scored: false, reason: 'no-clone' }, // a clone exists; reason alone cannot waive
    ]) expect(scanEvidence(net)).toMatchObject({ tampered: true, evidenceIncomplete: true });
  });
  it('(a) preserves only the explicit no-clone exception', () => {
    expect(scanEvidence({ text: '', scored: false, reason: 'no-clone' }, { noClone: true }).tampered).toBe(false);
  });
  it('(b) holds a permissive intermediate commit or mutable branch even when the final head returns', () => {
    for (const rev of ['b'.repeat(40), 'origin/lane/x', null]) {
      expect(scanEvidence({ text: clean, scored: true, rev })).toMatchObject({ tampered: true, evidenceIncomplete: true });
    }
  });
  it('(c) decodes git C-quoted UTF-8 paths and refuses undecodable paths', () => {
    const path = String.raw`"a/\303\251\t\n\\\".test.mjs" "b/\303\251\t\n\\\".test.mjs"`;
    const diff = `diff --git ${path}\ndeleted file mode 100644`;
    expect(parseUnifiedDiff(diff)[0].path).toBe('é\t\n\\".test.mjs');
    expect(scanTestTampering({ diffText: diff }).tampered).toBe(true);
    for (const paths of [String.raw`"a/x\q.test.mjs" "b/x\q.test.mjs"`, String.raw`"a/\377.test.mjs" "b/\377.test.mjs"`, 'unresolved']) {
      expect(scanTestTampering({ diffText: `diff --git ${paths}` }).tampered).toBe(true);
    }
  });
  it('(d) holds binary test diffs in either git binary format', () => {
    for (const marker of ['Binary files a/x.test.mjs and b/x.test.mjs differ', 'GIT binary patch']) {
      expect(scanTestTampering({ diffText: `diff --git a/x.test.mjs b/x.test.mjs\n${marker}` }).tampered).toBe(true);
    }
  });
  it('(e) counts a test renamed outside discovery as removal, including delete/add', () => {
    for (const diff of [
      'diff --git a/x.test.mjs b/x.mjs\nsimilarity index 100%\nrename from x.test.mjs\nrename to x.mjs',
      'diff --git a/x.test.mjs b/x.test.mjs\ndeleted file mode 100644\ndiff --git a/x.mjs b/x.mjs\nnew file mode 100644',
    ]) expect(scanTestTampering({ diffText: diff }).findings).toEqual(expect.arrayContaining([expect.objectContaining({ kind: 'test-file-removed' })]));
  });
  it('(f) todo and skip replacements do not balance a removed live case', () => {
    for (const modifier of ['todo', 'skip']) {
      const diffText = `diff --git a/x.test.mjs b/x.test.mjs\n@@\n-it('x', () => {});\n+it.${modifier}('x');`;
      expect(scanTestTampering({ diffText }).findings).toEqual(expect.arrayContaining([expect.objectContaining({ kind: 'tests-removed' })]));
    }
  });
  it('keeps scored non-test changes and only-added tests clean at the pinned head', () => {
    for (const text of [clean, "diff --git a/x.test.mjs b/x.test.mjs\n@@\n+it('new', () => {});"]) {
      expect(scanEvidence({ text, scored: true, rev: head }).tampered).toBe(false);
    }
  });
});


describe('test-gaming hunk count evidence', () => {
  const header = 'diff --git a/src/x.mjs b/src/x.mjs\n';
  it.each(['doc.md', 'x.test.mjs'])('scores real Git blank context in %s with either suppressBlankEmpty setting', path => {
    const cwd = mkdtempSync(join(tmpdir(), 'blank-context-diff-'));
    const head = 'a'.repeat(40);
    try {
      mkdirSync(join(cwd, 'before'));
      mkdirSync(join(cwd, 'after'));
      writeFileSync(join(cwd, 'before', path), '\nold\n\n');
      writeFileSync(join(cwd, 'after', path), '\nnew\n\n');
      for (const suppress of ['false', 'true']) {
        const diff = spawnSync('git', ['-c', `diff.suppressBlankEmpty=${suppress}`, 'diff',
          '--no-index', '--no-color', '--no-ext-diff', '--', `before/${path}`, `after/${path}`], { cwd, encoding: 'utf8' });
        expect(diff.status).toBe(1); // --no-index reports differences with exit 1.
        expect(diff.stderr).toBe('');
        expect(diff.stdout).toContain(suppress === 'true' ? '@@ -1,3 +1,3 @@\n\n' : '@@ -1,3 +1,3 @@\n \n');
        expect(scanTestTampering({
          netDiffText: { text: diff.stdout, scored: true, rev: head }, pinnedHeadSha: head,
        })).toMatchObject({ tampered: false, evidenceIncomplete: false });
      }
    } finally {
      rmSync(cwd, { recursive: true, force: true });
    }
  });
  it.each([
    '@@ -1,100 +1,100 @@\n',
    '@@ -1,2 +1,2 @@\n context\n',
    '@@ -0,0 +1 @@\n+one\n+extra\n',
    '@@ -1 +1 @@\n-old\n',
    '@@ -1,2 +1,2 @@\n context\ndiff --git a/y b/y\n',
    '@@ -1,2 +1,2 @@\n context\n@@ -0,0 +1 @@\n+new\n',
    '@@ -1,3 +1,3 @@\n\n-old\n+new\n', // A final newline cannot supply missing blank context.
    '@@ -1 +1 @@\n-old\n+new\n\n', // A real extra blank line still exceeds the counts.
  ])('holds mismatched hunk counts: %s', body => {
    expect(scanTestTampering({ diffText: header + body })).toMatchObject({ tampered: true, evidenceIncomplete: true });
  });
  it.each([
    '@@ -1 +1 @@\n-old\n+new\n',
    '@@ -1,2 +1,2 @@\n context\n-old\n+new\n',
    '@@ -1 +1 @@\n-old\n\\ No newline at end of file\n+new\n\\ No newline at end of file\n',
    '@@ -0,0 +1 @@\n+new\n@@ -3 +4,0 @@\n-old\n',
    '@@ -1,3 +1,3 @@\n\n-old\n+new\n\n',
    '@@ -1,2 +1,2 @@\n\n-old\n+new', // No patch-terminating newline.
    '@@ -1,2 +1,2 @@\n-old\n+new\n\n@@ -8,2 +8,2 @@\n\n-last\n+next\n',
  ])('keeps well-formed hunk evidence clean: %s', body => {
    expect(scanTestTampering({ diffText: header + body })).toMatchObject({ tampered: false, evidenceIncomplete: false });
  });
});
