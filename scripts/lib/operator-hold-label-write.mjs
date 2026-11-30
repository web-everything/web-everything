/** Person-only holds cannot be removed by automated label writers. No IO or escape hatch. */
import { ghCommandWords, parseGhApiArgs } from './gh-argv.mjs';

export const OPERATOR_HOLD_LABEL = 'hold:operator';

export function assertRemovableLabels(labels) {
  if (!Array.isArray(labels) || labels.some(label => typeof label !== 'string')) {
    throw Error('operator hold protection requires a readable label removal list');
  }
  // gh's string-slice flags parse CSV, including quoted fields. Conservatively reject
  // the protected name even inside a quoted comma-containing label.
  if (labels.some(label => label.split(',').some(part =>
    part.replaceAll('"', '').trim().toLowerCase() === OPERATOR_HOLD_LABEL))) {
    throw Error('operator hold removal refused: only a person may release this hold');
  }
}

/** The single argv builder for automated label removal, including injected transports. */
export function labelRemovalArgs(labels) {
  assertRemovableLabels(labels);
  return labels.flatMap(label => ['--remove-label', label]);
}

// Value-taking pr edit / issue edit flags (including global repository selection).
// Their values are data even when they look exactly like a removal flag.
const EDIT_LONG_VALUE_FLAGS = new Set([
  'body', 'body-file', 'title', 'repo', 'base', 'milestone', 'type',
  'add-assignee', 'add-label', 'add-project', 'add-reviewer',
  'remove-assignee', 'remove-project', 'remove-reviewer',
]);
const EDIT_SHORT_VALUE_FLAGS = new Set(['b', 'F', 't', 'R', 'B', 'm', 'a', 'l', 'r']);

/** Refuse named operator-hold removals and opaque GraphQL bodies before transport IO. */
export function assertSafeLabelWrite(args) {
  const [command, verb] = ghCommandWords(args);
  if (command?.word === 'api') {
    const api = parseGhApiArgs(args.slice(command.at + 1));
    // A file or stdin body can hide label removals even alongside an inline read query.
    // Require inline, inspectable arguments rather than reading caller-owned input here.
    if (api.positionals[0] === 'graphql' && api.input) {
      throw Error('operator hold protection requires an inspectable GraphQL body; use inline fields');
    }
  }
  if ((command?.word !== 'pr' && command?.word !== 'issue') || verb?.word !== 'edit') return;
  const remove = [];
  for (let i = 0; i < args.length; i++) {
    const arg = String(args[i]);
    if (arg === '--') break;
    if (arg === '--remove-label') remove.push(args[++i]);
    else if (arg.startsWith('--remove-label=')) remove.push(arg.slice('--remove-label='.length));
    else if (arg.startsWith('--')) {
      if (!arg.includes('=') && EDIT_LONG_VALUE_FLAGS.has(arg.slice(2))) i++;
    } else if (arg.startsWith('-') && EDIT_SHORT_VALUE_FLAGS.has(arg[1])) {
      // An attached short value consumes the rest of that token; a bare flag consumes the next token.
      if (arg.length === 2) i++;
    }
  }
  assertRemovableLabels(remove);
}
