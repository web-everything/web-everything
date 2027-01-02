/** PR #8372: lane transport calls end option parsing before a computed origin address. */
import { readFileSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { scanGitRemoteOptionSeparators } from '../../../check-standards-rules.mjs';

const ROOT = resolve(fileURLToPath(import.meta.url), '../../../../..');
const paths = ['scripts/lib/origin-proof.mjs', 'scripts/lane-pool.mjs'];

export default {
  id: 'lane-origin-option-separator',
  title: 'lane transport calls separate computed origins from Git options',
  card: 'we:PR#8372',
  fixedBy: { sha: 'HEAD', where: 'lane/we-lane-list-2-p2br1', paths },
  fixPresent: { marker: 'scanGitRemoteOptionSeparators' },
  async run({ root = ROOT, readSource = file => readFileSync(join(root, file), 'utf8') } = {}) {
    return { violations: scanGitRemoteOptionSeparators(paths.map(file => ({
      file, content: readSource(file),
    }))).map(hit => hit.message) };
  },
  judge(report) { return report.violations; },
};
