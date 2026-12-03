// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import * as rules from '../check-standards-rules.mjs';

const file = 'scripts/verify-lane.mjs';
const scan = content => rules.scanVerifyGateThrows([{ file, content }]);
describe('verify gate refusals require an explicit error classification', () => {
  it.each([
    'async function timedRunGate() { try { throw new Error("lost ownership"); } catch (e) { throw e; } }',
    'try { await runCountedTestGate(); throw new Error("refused"); } catch (e) { exitCode = 2; }',
    'try { await runCountedTestGate (\n); throw new Error("refused"); } catch (e) { exitCode = 2; }',
    'async function timedRunGate() { try { const refuse = () => { throw new Error("refused"); }; refuse(); } finally {} }',
    'async function timedRunGate() { try { throw Object.assign(new Error("refused"), { classification: "unknown" }); } finally {} }',
  ])('rejects an unclassified new gate error: %s', content => {
    expect(scan(content)).toHaveLength(1);
  });
  it.each(['infrastructure', 'superseded'])('allows the explicit %s outcome', classification => {
    expect(scan(`async function timedRunGate() { try {
      throw Object.assign(new Error('refused'), { classification: '${classification}' });
    } finally {} }`)).toEqual([]);
  });
  it('ignores strings, comments, rethrows and errors outside the gate try', () => {
    expect(scan(`throw new Error('CLI usage');
      async function timedRunGate() { try {
        // throw new Error('comment');
        const message = "throw new Error('text')";
      } catch (error) { throw error; } }`)).toEqual([]);
  });
  it('checks the production gate and reports findings through standards', () => {
    expect(scan(readFileSync(new URL('../verify-lane.mjs', import.meta.url), 'utf8'))).toEqual([]);
    const checker = readFileSync(new URL('../check-standards.mjs', import.meta.url), 'utf8');
    expect(checker).toMatch(/for \(const finding of scanVerifyGateThrows\(docs\)\) err\(finding\.message, finding\.descriptor\)/);
  });
});
