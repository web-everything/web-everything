/** Person-only holds cannot be removed by automated label writers. No IO or escape hatch. */
import { ghCommandWords, parseGhApiArgs } from './gh-argv.mjs';

export const OPERATOR_HOLD_LABEL = 'hold:operator';

// GraphQL permits comments and commas between tokens as well as whitespace.
const GRAPHQL_IGNORED = String.raw`(?:[\s,]|#[^\r\n]*(?=[\r\n]|$))*`;
const GRAPHQL_INPUT_VARIABLE = new RegExp(String.raw`\binput${GRAPHQL_IGNORED}:${GRAPHQL_IGNORED}\$`);
const GRAPHQL_LABEL_REMOVAL = new RegExp(String.raw`\b(?:removeLabelsFromLabelable|clearLabelsFromLabelable|deleteLabel|updateLabel)${GRAPHQL_IGNORED}\(`);

// Parse label's value-taking options so descriptions/repository names cannot be
// mistaken for a rename flag or the label being edited. Honour attached short values.
function labelWriteOptions(args) {
  const out = { labels: [], rename: false, force: false };
  const valueFlags = new Set(['repo', 'name', 'color', 'description']);
  for (let i = 0; i < args.length; i++) {
    const arg = String(args[i]);
    if (arg === '--') { out.labels.push(...args.slice(i + 1).map(String)); break; }
    if (arg.startsWith('--')) {
      const [name, value] = arg.slice(2).split('=');
      if (name === 'name') out.rename = true;
      if (name === 'force' && !/^(?:false|f|0)$/i.test(value ?? 'true')) out.force = true;
      if (valueFlags.has(name) && !arg.includes('=')) i++;
    } else if (arg.startsWith('-') && arg.length > 1) {
      for (let j = 1; j < arg.length; j++) {
        const flag = arg[j];
        if (flag === 'f') {
          if (!/^(?:false|f|0)$/i.test(arg[j + 1] === '=' ? arg.slice(j + 2) : 'true')) out.force = true;
          if (arg[j + 1] === '=') break;
        }
        if (flag === 'n') out.rename = true;
        if ('Rncd'.includes(flag)) { if (j === arg.length - 1) i++; break; }
      }
    } else out.labels.push(arg);
  }
  return out;
}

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

/** Defense at the transport boundary also covers computed flags and CLI passthrough. */
export function assertSafeLabelWrite(args) {
  const remove = [];
  for (let i = 0; i < args.length; i++) {
    const arg = String(args[i]);
    if (arg === '--remove-label') remove.push(args[++i]);
    else if (arg.startsWith('--remove-label=')) remove.push(arg.slice('--remove-label='.length));
  }
  assertRemovableLabels(remove);
  // Node IDs and whole-set replacement cannot prove which labels survive. Those
  // removal APIs are not used by automation; require the guarded named-label route.
  const [command, verb] = ghCommandWords(args);
  if (command?.word === 'api') {
    const api = parseGhApiArgs(args.slice(command.at + 1));
    const endpoint = decodeURIComponent(api.positionals[0] ?? '');
    const method = api.methods.at(-1) ?? (api.payload ? 'POST' : 'GET');
    // Inspect query syntax and variable keys, never free-text variable values. An
    // entire input variable is opaque (including defaults and @file values), so
    // require an inline input whose fields prove it is not replacing labels.
    const graphQlQuery = api.fields.filter(field => field.startsWith('query=')).map(field => field.slice(6)).join('\n')
      // String literals and comments are data even when they mention mutation names.
      .replace(/"""(?:\\"""|(?!""")[\s\S])*"""|"(?:\\[\s\S]|[^"\\])*"|#[^\r\n]*/g, ' ');
    const variableKeys = api.fields.map(field => field.split('=')[0]).join('\n');
    const replacesGraphQlLabels = /\b(?:updateIssue|updatePullRequest)\b/.test(graphQlQuery)
      && (/\blabelIds\b/.test(graphQlQuery + '\n' + variableKeys) || GRAPHQL_INPUT_VARIABLE.test(graphQlQuery));
    // gh accepts relative paths and full URLs, including enterprise API prefixes.
    const isGraphQl = /(?:^|\/)graphql\/?(?:[?#].*)?$/i.test(endpoint);
    if (isGraphQl && (api.input || replacesGraphQlLabels || GRAPHQL_LABEL_REMOVAL.test(graphQlQuery)
      || api.fields.some(field => /^query=@/.test(field)))) {
      throw Error('operator hold protection refuses opaque or destructive GraphQL label writes; use labelRemovalArgs');
    }
    const replacesLabels = !['GET', 'HEAD'].includes(method)
      && /\/issues\/[^/]+$/.test(endpoint)
      && (api.input || api.fields.some(field => /^labels(?:\[|=)/.test(field)));
    if ((['DELETE', 'PUT', 'PATCH'].includes(method) && /\/labels(?:\/|\?|$)/.test(endpoint)) || replacesLabels) {
      throw Error('operator hold protection refuses REST label removal/replacement; use labelRemovalArgs');
    }
  }
  if (command?.word === 'label' && verb?.word === 'delete') {
    assertRemovableLabels(args.slice(verb.at + 1).map(String));
  }
  if (command?.word === 'label' && ['edit', 'clone'].includes(verb?.word)) {
    const options = labelWriteOptions(args.slice(verb.at + 1));
    if (verb.word === 'edit' && options.rename) assertRemovableLabels(options.labels);
    // Clone has no label selector: a forced overwrite has an opaque target set.
    if (verb.word === 'clone' && options.force) {
      throw Error('operator hold protection refuses forced label cloning with an opaque label set');
    }
  }
}
