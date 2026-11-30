/** Person-only holds cannot be removed by automated label writers. No IO or escape hatch. */
import { ghCommandWords, parseGhApiArgs } from './gh-argv.mjs';

export const OPERATOR_HOLD_LABEL = 'hold:operator';

// GraphQL permits comments and commas between tokens as well as whitespace.
const GRAPHQL_IGNORED = String.raw`(?:[\s,]|#[^\r\n]*(?=[\r\n]|$))*`;
const GRAPHQL_INPUT_VARIABLE = new RegExp(String.raw`\binput${GRAPHQL_IGNORED}:${GRAPHQL_IGNORED}\$`);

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
    // Inspect the query and variables together, regardless of field order. An
    // entire input variable is opaque (including defaults and @file values), so
    // require an inline input whose fields prove it is not replacing labels.
    const graphQlFields = api.fields.join('\n');
    const replacesGraphQlLabels = /\b(?:updateIssue|updatePullRequest)\b/.test(graphQlFields)
      && (/\blabelIds\b/.test(graphQlFields) || GRAPHQL_INPUT_VARIABLE.test(graphQlFields));
    if (endpoint === 'graphql' && (api.input || replacesGraphQlLabels
      || api.fields.some(field => /^query=@/.test(field) || /removeLabelsFromLabelable/.test(field)))) {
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
}
