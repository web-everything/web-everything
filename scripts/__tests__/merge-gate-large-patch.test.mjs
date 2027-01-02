// @vitest-environment node
/** The merge gate holds a patch the review can't read, and no reader parses a patch with too many lines. */
import { describe, it, expect } from 'vitest';
import { computeNetDiffText, REVIEWABLE_DIFF_BYTES, NET_DIFF_MAX_LINES } from '../merge-ai-prs.mjs';
import { evaluateMergeGate } from '../lib/merge-gate-ci.mjs';

const read = (patch) => computeNetDiffText({
  rev: 'lane/made-up',
  basis: { ok: true, requestedFor: { remote: 'origin', base: 'main', rev: 'lane/made-up' }, diffBase: 'a'.repeat(40), candidate: 'b'.repeat(40) },
  // The first call asks for the git folders; any existing path will do.
  exec: (cmd, args) => (args.includes('--git-common-dir') ? '/made-up/common\n/made-up/git' : patch),
});

describe('a patch with too many lines', () => {
  it('is read up to the bound', () => {
    expect(read('\n'.repeat(NET_DIFF_MAX_LINES))).toMatchObject({ scored: true });
  });

  it('is not handed on to any parser above it', () => {
    expect(read('\n'.repeat(NET_DIFF_MAX_LINES + 1))).toMatchObject({ scored: false, text: '', reason: 'too-many-lines' });
  });
});
