import { expect, it } from 'vitest';
import { probeEnvEvidence } from '../../conveyor/soak/breaks/audited-tip-env-evidence.mjs';

it.each([
  ['forged ready path', {}],
  ['spoofed test flags', { testFlags: true }],
  ['unreadable trusted settings', { brokenSettings: true }],
  ['trusted evidence despite hostile environment', { trusted: true }],
])('audited-tip provenance: %s', (_name, options) => {
  const child = probeEnvEvidence(undefined, options);
  expect(child.error).toBeUndefined();
  expect(child.status, child.stderr).toBe(0);
  const result = JSON.parse(child.stdout);
  expect(result.allows).toBe(options.trusted === true);
  expect(result.revoked).toEqual(options.trusted ? [] : ['lane/forged-evidence']);
  expect(result.reads).not.toContain('/fixture/forged.jsonl');
  expect(result.reads).not.toContain('/fixture/env-home/ready.jsonl');
});
