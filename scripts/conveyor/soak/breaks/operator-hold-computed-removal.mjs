/** A cleanup selects labels by prefix; the real label provider refuses before its write. */
import { createGhProvider } from '../../../lib/review-label-provider.mjs';
import { defaultParkToHuman } from '../../../../skills-src/conveyor/reconcile-fix-dispatch-daemon.mjs';

export default {
  id: 'operator-hold-computed-removal',
  title: 'computed cleanup removals cannot erase an operator hold',
  card: 'PR-HOLD-STICKY / PR #7675',
  fixedBy: { sha: 'working-tree', where: 'operator hold label write boundary', paths: [
    'scripts/lib/review-label-provider.mjs', 'skills-src/conveyor/reconcile-fix-dispatch-daemon.mjs',
  ] },
  fixPresent() {
    try { createGhProvider({ exec: () => '' }).setLabels('fixture/project', 7, { remove: ['hold', 'operator'].join(':').split(',') }); }
    catch (error) { return /operator hold/i.test(error.message); }
    return false;
  },
  async run() {
    const violations = [], calls = [], refusals = [];
    let labels = ['review:pending', ['hold', 'operator'].join(':')];
    const remove = labels.filter(label => label.startsWith('hold' + ':'));
    const exec = args => {
      calls.push(args);
      labels = labels.filter(label => !args.some((arg, i) => arg === '--remove-label' && args[i + 1] === label));
      return '';
    };
    const provider = createGhProvider({ exec });
    try { provider.setLabels('fixture/project', 7, { remove }); }
    catch (error) { refusals.push(error.message); }
    // The skill daemon's injected executor must not bypass the shared argv builder.
    try { defaultParkToHuman({ repo: 'fixture/project', pr: 7, addLabel: 'review:human',
      removeLabels: ['review:pending', ...remove], exec: (_command, args) => exec(args) }); }
    catch (error) { refusals.push(error.message); }
    if (refusals.length !== 2 || refusals.some(message => !/operator hold/i.test(message))) violations.push('cleanup did not refuse protected removals');
    if (calls.length) violations.push('cleanup reached the label write transport');
    if (labels.length !== 2 || !labels.includes('hold:operator')) violations.push('cleanup altered labels');
    return { violations, calls, labels, refusals };
  },
  judge: report => report.violations,
};
