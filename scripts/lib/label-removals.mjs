/** Label removal is a write boundary: inspect resolved names, never their source spelling. */
import { ghCommandWords, parseGhApiArgs } from './gh-argv.mjs';
export const OPERATOR_HOLD_LABEL = 'hold:operator';

export function labelRemovalArgs(remove = []) {
  if (!Array.isArray(remove)) throw new Error('label removal requires an array of non-empty label names');
  const names = [...remove];
  if (names.some(label => typeof label !== 'string' || !label.trim())) {
    throw new Error('label removal requires an array of non-empty label names');
  }
  // gh accepts CSV names (including double quotes); GitHub label matching is case-insensitive.
  // Conservatively strip CSV quotes for the refusal only; preserve the caller's argv bytes.
  if (names.some(label => label.split(',').some(name => name.replaceAll('"', '').trim().toLowerCase() === OPERATOR_HOLD_LABEL))) {
    throw new Error('refusing to remove operator hold');
  }
  return names.flatMap(label => ['--remove-label', label]);
}

/** Backstop for fully computed argv, at both the importable gh wrapper and its CLI shim. */
export function assertSafeLabelRemovalArgv(args) {
  const words = ghCommandWords(args);
  if (['pr', 'issue'].includes(words[0]?.word) && words[1]?.word === 'edit') {
    const remove = [];
    const valueFlags = new Set(['--add-label', '--add-assignee', '--remove-assignee', '--add-reviewer', '--remove-reviewer',
      '--add-project', '--remove-project', '--body', '-b', '--body-file', '-F', '--title', '-t', '--base', '-B',
      '--milestone', '-m', '--repo', '-R']);
    for (let i = words[1].at + 1; i < args.length; i++) {
      if (args[i] === '--') break;
      if (args[i] === '--remove-label') remove.push(args[++i]);
      else if (typeof args[i] === 'string' && args[i].startsWith('--remove-label=')) remove.push(args[i].slice(15));
      else if (valueFlags.has(args[i])) i++;
    }
    labelRemovalArgs(remove);
  }
  if (words[0]?.word === 'label' && words[1]?.word === 'delete') {
    labelRemovalArgs(args.slice(words[1].at + 1));
  }
  if (words[0]?.word !== 'api') return;
  const api = parseGhApiArgs(args.slice(words[0].at + 1));
  const endpoint = api.positionals[0] ?? '';
  const method = api.methods.at(-1) ?? (api.payload ? 'POST' : 'GET');
  // IDs and whole-set replacement cannot prove which label is removed.
  // Use the name-based builder instead; POST /labels is additive and remains allowed.
  if (/\/labels(?:\/|$|\?)/.test(endpoint) && !['GET', 'HEAD', 'POST'].includes(method)) {
    throw new Error('label API removal must use the operator hold guarded label builder');
  }
  if (endpoint === 'graphql' && api.fields.some(field => /(?:removeLabelsFromLabelable|deleteLabel|labelIds\s*:)/.test(field))) {
    throw new Error('label API removal must use the operator hold guarded label builder');
  }
}
