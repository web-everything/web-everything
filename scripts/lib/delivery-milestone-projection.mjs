import { createHash } from 'node:crypto';
import { isStrictUtcTimestamp } from './strict-utc-timestamp.mjs';

const ERROR = 'Invalid delivery milestone evidence';
const CODES = ['evidence_missing', 'evidence_invalid', 'evidence_conflict'];
const own = (value, key) => Object.hasOwn(value, key);
const objectLike = value => value !== null && typeof value === 'object';
const plain = value => objectLike(value) && [Object.prototype, null].includes(Object.getPrototypeOf(value));
const exact = (value, keys) => plain(value) && Reflect.ownKeys(value).length === keys.length && keys.every(key => own(value, key));
const reject = () => { throw new TypeError(ERROR); };
const identifier = value => typeof value === 'string' && value.length > 0 && !hasSurrogate(value);
function hasSurrogate(value) {
  // Iteration by code point preserves a lone surrogate but combines valid pairs.
  return typeof value === 'string' && [...value].some(char => char.length === 1 && /[\uD800-\uDFFF]/u.test(char));
}
function scanIdentifier(value) { if (hasSurrogate(value)) reject(); }
function scanField(value, key) { if (objectLike(value) && own(value, key)) scanIdentifier(value[key]); }
function scanEndpoint(value) { scanField(value, 'namespace'); scanField(value, 'stepId'); }
function scanPlan(data) {
  if (!objectLike(data)) return;
  for (const key of ['work', 'rulings']) if (Array.isArray(data[key])) for (const record of data[key]) scanField(record, 'id');
  if (objectLike(data.flow) && Array.isArray(data.flow.steps)) for (const step of data.flow.steps) {
    scanField(step, 'id'); scanField(step, 'ref');
    if (objectLike(step) && Array.isArray(step.after)) step.after.forEach(scanIdentifier);
  }
}
function scanSidecar(data) {
  if (objectLike(data) && Array.isArray(data.edges)) for (const edge of data.edges) {
    if (objectLike(edge)) { scanEndpoint(edge.from); scanEndpoint(edge.to); }
  }
}
function wrapper(value) {
  if (!exact(value, ['outcome', 'observedAt', 'hash', 'data']) ||
      !['success', 'failure'].includes(value.outcome) ||
      (value.outcome === 'failure' && value.data !== null) ||
      !(value.observedAt === null || isStrictUtcTimestamp(value.observedAt)) ||
      !(value.hash === null || (typeof value.hash === 'string' && value.hash.length > 0))) reject();
}
function registryData(data) {
  if (!plain(data) || !Array.isArray(data.entries) || !Array.isArray(data.sidecars)) reject();
  const entries = new Map();
  const inventory = new Map();
  for (const entry of data.entries) {
    if (!plain(entry) || !identifier(entry.id) || !plain(entry.references) || entries.has(entry.id)) reject();
    const references = new Map();
    for (const alias of Reflect.ownKeys(entry.references)) {
      const target = entry.references[alias];
      if (!identifier(alias) || !exact(target, ['namespace', 'stepId']) || !identifier(target.namespace) || !identifier(target.stepId)) reject();
      references.set(alias, target);
    }
    entries.set(entry.id, references);
  }
  for (const item of data.sidecars) {
    if (!plain(item) || !identifier(item.id) || inventory.has(item.id) || !Array.isArray(item.applicableNamespaces) ||
        ![...item.applicableNamespaces].every(identifier) || new Set(item.applicableNamespaces).size !== item.applicableNamespaces.length ||
        item.applicableNamespaces.some(ns => !entries.has(ns))) reject();
    inventory.set(item.id, item.applicableNamespaces);
  }
  for (const references of entries.values()) for (const target of references.values()) if (!entries.has(target.namespace)) reject();
  return { entries, inventory };
}
function classifyPlan(evidence) {
  if (!evidence || evidence.outcome === 'failure') return { status: 'evidence_missing' };
  const data = evidence.data;
  const invalid = { status: 'evidence_invalid' };
  if (!plain(data) || !plain(data.flow) || !Array.isArray(data.flow.steps) || !Array.isArray(data.work) || !Array.isArray(data.rulings)) return invalid;
  if (![...data.work, ...data.rulings].every(record => plain(record) && identifier(record.id))) return invalid;
  const steps = new Map();
  for (const step of data.flow.steps) {
    if (!plain(step) || !identifier(step.id) || typeof step.kind !== 'string' || steps.has(step.id) ||
        (own(step, 'ref') && !identifier(step.ref)) ||
        (Array.isArray(step.after) && ![...step.after].every(identifier))) return invalid;
    steps.set(step.id, step);
  }
  return { status: null, steps, work: data.work, rulings: data.rulings };
}
function classifySidecar(evidence) {
  if (!evidence || evidence.outcome === 'failure') return { status: 'evidence_missing' };
  const data = evidence.data;
  const validEndpoint = value => plain(value) && identifier(value.namespace) && identifier(value.stepId);
  if (!plain(data) || !Array.isArray(data.edges) || ![...data.edges].every(edge => plain(edge) && validEndpoint(edge.from) && validEndpoint(edge.to))) return { status: 'evidence_invalid' };
  return { status: null, edges: data.edges };
}
function opaqueId(namespace, stepId) {
  const hash = createHash('sha256').update('delivery-milestone-id:v1\0');
  for (const value of [namespace, stepId]) {
    const bytes = Buffer.from(value, 'utf8');
    if (bytes.length > 0xffffffff) reject();
    const length = Buffer.alloc(4);
    length.writeUInt32BE(bytes.length);
    hash.update(length).update(bytes);
  }
  return `m-${hash.digest('hex')}`;
}
const label = kind => kind === 'gate' ? 'Delivery gate' : 'Delivery work item';
const publicEndpoint = node => ({ id: node.id, label: label(node.step.kind) });
const compareIds = (a, b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
function validateOutput(result) {
  const validEndpoint = value => exact(value, ['id', 'label']) && /^m-[a-f0-9]{64}$/.test(value.id) && ['Delivery gate', 'Delivery work item'].includes(value.label);
  if (!exact(result, ['snapshotId', 'rows', 'diagnostics']) || !Array.isArray(result.rows) || !Array.isArray(result.diagnostics) ||
      !result.rows.every(row => exact(row, ['id', 'label', 'topology', 'dependencies']) && validEndpoint({ id: row.id, label: row.label }) &&
        ['known', 'unknown'].includes(row.topology) && Array.isArray(row.dependencies) && row.dependencies.every(validEndpoint)) ||
      !result.diagnostics.every(item => exact(item, ['code']) && CODES.includes(item.code))) reject();
  return result;
}

/** Pure dependency projection. Evidence acquisition and publication belong to callers. */
export function projectDeliveryMilestones(input) {
  if (!exact(input, ['snapshotId', 'registry', 'plans', 'sidecars']) ||
      typeof input.snapshotId !== 'string' || !/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,63}$/.test(input.snapshotId) ||
      !plain(input.plans) || !plain(input.sidecars)) reject();
  const { snapshotId, registry, plans, sidecars } = input;
  wrapper(registry);
  const finish = (rows, codes) => validateOutput({ snapshotId, rows, diagnostics: CODES.filter(code => codes.has(code)).map(code => ({ code })) });
  if (registry.outcome === 'failure') return finish([], new Set(['evidence_missing']));
  const { entries, inventory } = registryData(registry.data);

  // Validate every retained wrapper before inspecting any of its successful data.
  for (const ns of entries.keys()) if (own(plans, ns)) wrapper(plans[ns]);
  for (const key of inventory.keys()) if (own(sidecars, key)) wrapper(sidecars[key]);
  for (const ns of entries.keys()) if (own(plans, ns) && plans[ns].outcome === 'success') scanPlan(plans[ns].data);
  for (const key of inventory.keys()) if (own(sidecars, key) && sidecars[key].outcome === 'success') scanSidecar(sidecars[key].data);
  const planStates = new Map([...entries.keys()].map(ns => [ns, classifyPlan(own(plans, ns) ? plans[ns] : null)]));
  const sidecarStates = new Map([...inventory.keys()].map(key => [key, classifySidecar(own(sidecars, key) ? sidecars[key] : null)]));
  const codes = new Set();
  const namespaceIssues = new Map([...entries.keys()].map(ns => [ns, new Set()]));
  const uncertainNamespaces = new Set();
  for (const [key, namespaces] of inventory) {
    const status = sidecarStates.get(key).status;
    if (status) for (const ns of namespaces) { uncertainNamespaces.add(ns); namespaceIssues.get(ns).add(status); }
    // Delivery applicability is relevant even when there are no eligible rows.
    if (status && namespaces.includes('dlv')) codes.add(status);
  }
  if (!entries.has('dlv')) return finish([], new Set());
  if (planStates.get('dlv').status) codes.add(planStates.get('dlv').status);

  const nodes = new Map();
  function eligible(ns, stepId) {
    const state = planStates.get(ns);
    if (!state || state.status) return { node: null, code: null };
    const step = state.steps.get(stepId);
    if (!step || !['task', 'gate'].includes(step.kind)) return { node: null, code: 'evidence_missing' };
    if (!own(step, 'ref')) return { node: null, code: 'evidence_invalid' };
    const records = step.kind === 'task' ? state.work : state.rulings;
    const count = records.filter(record => record.id === step.ref).length;
    if (count !== 1) return { node: null, code: count === 0 ? 'evidence_missing' : 'evidence_conflict' };
    const id = opaqueId(ns, stepId);
    if (!nodes.has(id)) nodes.set(id, { id, ns, step, edges: [], originPaths: [] });
    return { node: nodes.get(id), code: null };
  }
  function resolve(namespace, stepId) {
    const seen = new Set();
    const namespaces = new Set();
    const diagnostics = new Set();
    let unknown = false;
    for (;;) {
      const key = JSON.stringify([namespace, stepId]);
      if (seen.has(key)) { diagnostics.add('evidence_conflict'); return { node: null, namespaces, diagnostics, unknown: true }; }
      seen.add(key); namespaces.add(namespace);
      if (!planStates.has(namespace) || planStates.get(namespace).status) unknown = true;
      const references = entries.get(namespace);
      if (references?.has(stepId)) { const target = references.get(stepId); namespace = target.namespace; stepId = target.stepId; continue; }
      const { node, code } = eligible(namespace, stepId);
      if (code) diagnostics.add(code);
      return { node, namespaces, diagnostics, unknown: unknown || !node };
    }
  }
  const publicNodes = [];
  const delivery = planStates.get('dlv');
  if (!delivery.status) for (const step of delivery.steps.values()) {
    if (entries.get('dlv').has(step.id) || !['task', 'gate'].includes(step.kind)) continue;
    const result = eligible('dlv', step.id);
    if (result.node) publicNodes.push(result.node); else if (result.code) codes.add(result.code);
  }
  for (const [key, state] of sidecarStates) {
    if (state.status) continue;
    for (const edge of state.edges) {
      const origin = resolve(edge.from.namespace, edge.from.stepId);
      if (!origin.node) {
        // No canonical origin can bound this uncertainty to a particular step.
        for (const ns of inventory.get(key)) {
          uncertainNamespaces.add(ns);
          for (const code of origin.diagnostics) namespaceIssues.get(ns).add(code);
        }
      } else {
        origin.node.originPaths.push(origin);
        origin.node.edges.push(resolve(edge.to.namespace, edge.to.stepId));
      }
    }
  }
  // Resolving dependencies can discover more external nodes; Map iteration visits them too.
  for (const node of nodes.values()) {
    if (own(node.step, 'after')) {
      if (!Array.isArray(node.step.after)) node.invalidAfter = true;
      else for (const dependency of node.step.after) node.edges.push(resolve(node.ns, dependency));
    }
  }
  function pathEvidence(resolution, result) {
    if (resolution.unknown) result.known = false;
    for (const code of resolution.diagnostics) result.codes.add(code);
    for (const ns of resolution.namespaces) {
      if (uncertainNamespaces.has(ns)) result.known = false;
      for (const code of namespaceIssues.get(ns) ?? []) result.codes.add(code);
    }
  }
  function traverse(root, result) {
    const active = new Set();
    const visited = new Set();
    // Keep DFS frames on the heap so valid dependency depth cannot exhaust the call stack.
    const stack = [{ node: root, nextEdge: 0 }];
    while (stack.length) {
      const frame = stack.at(-1);
      const { node } = frame;
      if (frame.nextEdge === 0) {
        active.add(node.id);
        pathEvidence({ unknown: false, namespaces: [node.ns], diagnostics: [] }, result);
        for (const origin of node.originPaths) pathEvidence(origin, result);
        if (node.invalidAfter) { result.known = false; result.codes.add('evidence_invalid'); }
      }
      if (frame.nextEdge === node.edges.length) {
        active.delete(node.id); visited.add(node.id); stack.pop();
        continue;
      }
      const dependency = node.edges[frame.nextEdge++];
      pathEvidence(dependency, result);
      if (!dependency.node) continue;
      if (active.has(dependency.node.id)) { result.known = false; result.codes.add('evidence_conflict'); }
      else if (!visited.has(dependency.node.id)) stack.push({ node: dependency.node, nextEdge: 0 });
    }
  }
  const rows = publicNodes.map(node => {
    const result = { known: true, codes: new Set() };
    traverse(node, result);
    for (const code of result.codes) codes.add(code);
    const dependencies = new Map(node.edges.filter(edge => edge.node).map(edge => [edge.node.id, publicEndpoint(edge.node)]));
    return { ...publicEndpoint(node), topology: result.known ? 'known' : 'unknown', dependencies: [...dependencies.values()].sort(compareIds) };
  }).sort(compareIds);
  return finish(rows, codes);
}
