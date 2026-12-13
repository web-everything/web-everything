import { canonicalize, digestOf } from './canonical.mjs';

// Shape contracts for daemon-profile v0.1. Kept independent of filesystem and runtime consumers.
export const shapes = {
  "absUri": {"type":"string","pattern":"^[a-z][a-z0-9+.-]*:"},
  "slug": {"type":"string","pattern":"^[a-z][a-z0-9-]*$"},
  "dateTime": {"type":"string","pattern":"(Z|[+-][0-9]{2}:[0-9]{2})$"},
  "duration": {"type":"string","pattern":"^P(?!$)([0-9]+D)?(T(?=[0-9])([0-9]+H)?([0-9]+M)?([0-9]+S)?)?$"},
  "digest": {"type":"object","minProperties":1,"properties":{"sha256":{"type":"string","pattern":"^[0-9a-f]{64}$"},"gitCommit":{"type":"string","pattern":"^([0-9a-f]{40}|[0-9a-f]{64})$"}},"additionalProperties":false},
  "ref": {"type":"object","required":["uri","digest"],"properties":{"uri":{"$ref":"#/$defs/absUri"},"digest":{"$ref":"#/$defs/digest"}},"additionalProperties":false},
  "mode": {"enum":["shadow","enforce"]},
  "stepType": {"enum":["poll","claim","act","report","wait"]},
  "step": {"type":"object","required":["key","from","event","guard","outcome","route","to"],"properties":{"key":{"type":"string","minLength":1},"from":{"type":"string","minLength":1},"event":{"type":"string","minLength":1},"guard":{"type":["string","null"]},"outcome":{"type":["string","null"]},"route":{"enum":["advance","wait","retry","escalate","fail"]},"to":{"type":"string","minLength":1}},"additionalProperties":false},
  "binding": {"type":"object","required":["state","type","plug","inputs","outputs","effects","codePaths"],"properties":{"state":{"type":"string","minLength":1},"type":{"$ref":"#/$defs/stepType"},"plug":{"$ref":"#/$defs/ref"},"inputs":{"type":"array","items":{"type":"string","minLength":1},"uniqueItems":true},"outputs":{"type":"array","minItems":1,"items":{"type":"string","minLength":1},"uniqueItems":true},"effects":{"type":"array","items":{"type":"string","minLength":1},"uniqueItems":true},"codePaths":{"type":"array","minItems":1,"items":{"type":"string","minLength":1}},"strict":{"type":"boolean"}},"allOf":[{"if":{"properties":{"type":{"enum":["poll","wait"],"type":"string"}},"type":"object"},"then":{"properties":{"effects":{"maxItems":0,"type":"array"}},"type":"object"}},{"if":{"properties":{"type":{"enum":["claim","act","report"],"type":"string"}},"type":"object"},"then":{"properties":{"effects":{"minItems":1,"type":"array"}},"type":"object"}},{"if":{"properties":{"type":{"const":"act","type":"string"}},"type":"object"},"then":{"properties":{"inputs":{"contains":{"const":"lease"},"type":"array"}},"type":"object"}},{"if":{"properties":{"type":{"const":"claim","type":"string"}},"type":"object"},"then":{"properties":{"outputs":{"contains":{"const":"lease"},"type":"array"}},"type":"object"}}],"additionalProperties":false},
  "schedule": {"type":"object","minProperties":1,"maxProperties":1,"properties":{"every":{"$ref":"#/$defs/duration"},"after":{"$ref":"#/$defs/duration"},"cron":{"type":"string","minLength":9},"on":{"type":"object"}},"additionalProperties":false},
  "profile": {"type":"object","required":["profileType","id","daemon","engine","flow","host","schedule","bindings","policy"],"properties":{"profileType":{"const":"https://everstandards.dev/flow/daemon-profile/v0.1"},"id":{"$ref":"#/$defs/absUri"},"daemon":{"$ref":"#/$defs/slug"},"engine":{"const":"FlowEngine/v0"},"flow":{"$ref":"#/$defs/ref"},"host":{"type":"object","required":["id","version"],"properties":{"id":{"$ref":"#/$defs/absUri"},"version":{"type":"string","minLength":1}},"additionalProperties":false},"schedule":{"$ref":"#/$defs/schedule"},"bindings":{"type":"array","minItems":1,"items":{"$ref":"#/$defs/binding"}},"policy":{"$ref":"#/$defs/ref"},"supersedes":{"$ref":"#/$defs/ref"}},"additionalProperties":false},
  "daemonSettings": {"type":"object","properties":{"mode":{"$ref":"#/$defs/mode"},"lease":{"type":"object","required":["duration"],"properties":{"duration":{"$ref":"#/$defs/duration"}},"additionalProperties":false},"parity":{"type":"object","required":["minRows","window","maxDisagree","minTier"],"properties":{"minRows":{"type":"integer","minimum":1},"window":{"$ref":"#/$defs/duration"},"maxDisagree":{"type":"integer","minimum":0},"minTier":{"enum":["probe","replayed","asserted"]}},"additionalProperties":false}},"additionalProperties":false},
  "policy": {"type":"object","required":["policyType","id","level"],"properties":{"policyType":{"const":"https://everstandards.dev/flow/daemon-policy/v0.1"},"id":{"$ref":"#/$defs/absUri"},"level":{"enum":["company","org","team","repo"]},"parent":{"$ref":"#/$defs/ref"},"daemons":{"type":"object","propertyNames":{"$ref":"#/$defs/slug"},"additionalProperties":{"$ref":"#/$defs/daemonSettings"}},"loosens":{"type":"array","items":{"type":"object","required":["path","approval"],"properties":{"path":{"type":"string","pattern":"^/"},"approval":{"$ref":"#/$defs/ref"}},"additionalProperties":false}}},"if":{"properties":{"level":{"const":"company"}},"type":"object"},"then":{"not":{"required":["parent"]},"type":"object"},"else":{"required":["parent"],"type":"object"},"additionalProperties":false},
  "tick": {"type":"object","required":["tickType","id","daemon","host","seq","tickAt","mode","profile","flow","code","projection","plan","actual","inFlight"],"properties":{"tickType":{"const":"https://everstandards.dev/flow/daemon-tick/v0.1"},"id":{"$ref":"#/$defs/absUri"},"daemon":{"$ref":"#/$defs/slug"},"host":{"$ref":"#/$defs/absUri"},"seq":{"type":"integer","minimum":1},"tickAt":{"$ref":"#/$defs/dateTime"},"mode":{"$ref":"#/$defs/mode"},"profile":{"$ref":"#/$defs/ref"},"flow":{"$ref":"#/$defs/ref"},"policy":{"$ref":"#/$defs/ref"},"code":{"type":"object","required":["declared","running","scope"],"properties":{"declared":{"$ref":"#/$defs/digest"},"running":{"$ref":"#/$defs/digest"},"scope":{"enum":["paths","tree"]},"outsideDrift":{"type":"boolean"},"overlay":{"type":"object","required":["ref","status"],"properties":{"ref":{"$ref":"#/$defs/digest"},"status":{"enum":["loaded","set-aside"]},"alert":{"$ref":"#/$defs/absUri"}},"additionalProperties":false}},"additionalProperties":false},"projection":{"type":"object","required":["digest","seq","now"],"properties":{"uri":{"$ref":"#/$defs/absUri"},"digest":{"$ref":"#/$defs/digest"},"seq":{"type":"integer","minimum":0},"now":{"$ref":"#/$defs/dateTime"}},"additionalProperties":false},"plan":{"type":["array","null"],"items":{"$ref":"#/$defs/step"}},"actual":{"type":"array","items":{"$ref":"#/$defs/actual"}},"refused":{"type":"object","required":["reason"],"properties":{"reason":{"enum":["stale-code","stale-flow","stale-profile","lease-unknown","policy-missing"]}},"additionalProperties":false},"inFlight":{"type":"array","items":{"type":"string"}},"parity":{"$ref":"#/$defs/ref"}},"if":{"properties":{"mode":{"const":"shadow"}},"type":"object"},"then":{"required":["parity"],"type":"object"},"additionalProperties":false},
  "parityNative": {"type":"object","required":["daemon","tick","projection","flowDigest","codeDigest","plan","actual","agree"],"properties":{"daemon":{"$ref":"#/$defs/slug"},"tick":{"$ref":"#/$defs/absUri"},"projection":{"type":"object","required":["digest","seq"],"properties":{"digest":{"$ref":"#/$defs/digest"},"seq":{"type":"integer","minimum":0}},"additionalProperties":false},"flowDigest":{"$ref":"#/$defs/digest"},"codeDigest":{"$ref":"#/$defs/digest"},"plan":{"type":["array","null"],"items":{"$ref":"#/$defs/step"}},"actual":{"type":["array","null"],"items":{"$ref":"#/$defs/step"}},"agree":{"enum":["agree","disagree","unknown"]},"finding":{"$ref":"#/$defs/ref"}},"additionalProperties":false}
};

export const PROFILE_REQUIRED = shapes.profile.required;
export const PROFILE_ALLOWED = Object.keys(shapes.profile.properties);
export const POLICY_REQUIRED = shapes.policy.required;
export const POLICY_ALLOWED = Object.keys(shapes.policy.properties);
export const POLICY_LEVELS = shapes.policy.properties.level.enum;
export const LOOSENS_REQUIRED = shapes.policy.properties.loosens.items.required;
export const LOOSENS_ALLOWED = Object.keys(shapes.policy.properties.loosens.items.properties);
export const DAEMON_ALLOWED = Object.keys(shapes.daemonSettings.properties);
export const LEASE_REQUIRED = shapes.daemonSettings.properties.lease.required;
export const PARITY_REQUIRED = shapes.daemonSettings.properties.parity.required;
export const PARITY_MIN_ROWS = shapes.daemonSettings.properties.parity.properties.minRows.minimum;
export const PARITY_MAX_DISAGREE = shapes.daemonSettings.properties.parity.properties.maxDisagree.minimum;
export const PARITY_TIERS = shapes.daemonSettings.properties.parity.properties.minTier.enum;
export const PATTERNS = Object.fromEntries([
  ...['absUri', 'slug', 'duration', 'dateTime'].map((name) => [name, shapes[name].pattern]),
  ...Object.entries(shapes.digest.properties).map(([name, shape]) => [name, shape.pattern]),
]);
const object = (x) => x !== null && typeof x === 'object' && !Array.isArray(x);
const matches = (pattern, value) => typeof value === 'string' && new RegExp(pattern).test(value);
export const isDigest = (x) => object(x) && Object.keys(x).length > 0 && Object.entries(x).every(([key, value]) => ['sha256', 'gitCommit'].includes(key) && matches(PATTERNS[key], value));
export const isPin = (x) => isDigest(x) && Object.hasOwn(x, 'sha256');

function failure(reason, path) { throw Object.assign(Error(reason), { reason, path }); }
const pointer = (key) => String(key).replace(/~/g, '~0').replace(/\//g, '~1');

// Small, closed shape interpreter; no schema discovery, IO, or host state.
export function validate(value, shape, path = '', reason = 'invalid-profile') {
  if (shape.$ref) {
    const name = shape.$ref.split('/').at(-1);
    if (name === 'digest') {
      if (!(reason === 'invalid-tick-field' ? isDigest(value) : isPin(value))) failure('invalid-digest', path);
      return;
    }
    if (!Object.hasOwn(shapes, name)) failure(reason, path);
    return validate(value, shapes[name], path, reason);
  }
  if (shape.type) {
    const types = Array.isArray(shape.type) ? shape.type : [shape.type];
    const type = value === null ? 'null' : Array.isArray(value) ? 'array' : typeof value;
    if (!types.includes(type) && !(types.includes('integer') && Number.isInteger(value))) failure(reason, path);
  }
  if (Object.hasOwn(shape, 'const') && value !== shape.const) failure(reason, path);
  if (shape.enum && !shape.enum.includes(value)) failure(reason, path);
  if (shape.pattern && !matches(shape.pattern, value)) failure(reason, path);
  if (shape === shapes.dateTime && (!/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?(?:Z|[+-]\d\d:\d\d)$/.test(value) || !Number.isFinite(Date.parse(value)))) failure(reason, path);
  if (typeof value === 'string' && value.length < (shape.minLength ?? 0)) failure(reason, path);
  if (typeof value === 'number' && value < (shape.minimum ?? -Infinity)) failure(reason, path);
  if (Array.isArray(value)) {
    if (value.length < (shape.minItems ?? 0) || value.length > (shape.maxItems ?? Infinity)) failure(reason, path);
    if (shape.uniqueItems && new Set(value.map(canonicalize)).size !== value.length) failure(reason, path);
    if (shape.contains && !value.includes(shape.contains.const)) failure(reason, path);
    if (shape.items) value.forEach((item, index) => validate(item, shape.items, `${path}/${index}`, reason));
  }
  if (object(value)) {
    for (const key of shape.required ?? []) if (!Object.hasOwn(value, key)) failure(reason, `${path}/${pointer(key)}`);
    if (shape.not?.required?.every((key) => Object.hasOwn(value, key))) failure(reason, `${path}/${pointer(shape.not.required[0])}`);
    const keys = Object.keys(value);
    if (keys.length < (shape.minProperties ?? 0) || keys.length > (shape.maxProperties ?? Infinity)) failure(reason, path);
    for (const key of keys) {
      const next = `${path}/${pointer(key)}`;
      if (shape.propertyNames) validate(key, shape.propertyNames, next, reason);
      if (shape.properties && Object.hasOwn(shape.properties, key)) validate(value[key], shape.properties[key], next, reason);
      else if (shape.additionalProperties === false) failure(reason, next);
      else if (object(shape.additionalProperties)) validate(value[key], shape.additionalProperties, next, reason);
    }
  }
  for (const part of shape.allOf ?? []) validate(value, part, path, reason);
  if (shape.if) {
    let applies = true;
    try { validate(value, shape.if, path, reason); } catch { applies = false; }
    const branch = applies ? shape.then : shape.else;
    if (branch) validate(value, branch, path, reason);
  }
}

// JSON.parse accepts duplicate keys; the switch and profile loader must refuse them.
export function parseStrict(text) {
  try {
    const value = JSON.parse(text);
    let pos = 0;
    const space = () => { while (/\s/.test(text[pos] ?? '') && pos < text.length) pos++; };
    function string() {
      const start = pos++;
      while (pos < text.length) {
        if (text[pos++] === '"') return JSON.parse(text.slice(start, pos));
        if (text[pos - 1] === '\\') pos++;
      }
      throw Error();
    }
    function visit() {
      space();
      const c = text[pos];
      if (c === '"') { string(); return; }
      if (c === '{' || c === '[') {
        pos++; space();
        const end = c === '{' ? '}' : ']';
        const keys = new Set();
        if (text[pos] === end) { pos++; return; }
        do {
          space();
          if (c === '{') {
            const key = string();
            if (keys.has(key)) throw Error();
            keys.add(key); space(); pos++;
          }
          visit(); space();
          if (text[pos] === end) { pos++; return; }
          pos++;
        } while (pos < text.length);
      } else { while (pos < text.length && !/[\s,\]}]/.test(text[pos])) pos++; }
    }
    visit();
    return value;
  } catch { throw Error('invalid-json'); }
}
export function readSwitch(text) {
  try { return parseStrict(text)?.flowHost?.enabled === true; } catch { return false; }
}
const duration = (text) => {
  const m = /^P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/.exec(text ?? '');
  return m ? (((Number(m[1] ?? 0) * 24 + Number(m[2] ?? 0)) * 60 + Number(m[3] ?? 0)) * 60 + Number(m[4] ?? 0)) * 1000 : NaN;
};
const tiers = { asserted: 0, replayed: 1, probe: 2 };
export function resolvePolicy(chain) {
  let index = 0;
  try {
    if (!Array.isArray(chain) || chain.length === 0) failure('policy-chain-broken', '');
    // Shape validation precedes chain and approval checks across the entire input.
    for (index = 0; index < chain.length; index++) validate(chain[index], shapes.policy, '', 'invalid-policy');
    const effective = { daemons: {} };
    for (index = 0; index < chain.length; index++) {
      const policy = chain[index];
      if (index === 0) {
        if (policy.level !== 'company') failure('policy-chain-broken', '/level');
      } else {
        const parent = chain[index - 1];
        if (POLICY_LEVELS.indexOf(policy.level) <= POLICY_LEVELS.indexOf(parent.level)) failure('policy-chain-broken', '/level');
        if (policy.parent.uri !== parent.id) failure('policy-chain-broken', '/parent/uri');
        if (policy.parent.digest.sha256 !== digestOf(parent).sha256) failure('policy-chain-broken', '/parent/digest');
        for (const [name, child] of Object.entries(policy.daemons ?? {})) {
          const previous = effective.daemons[name] ?? {};
          const paths = [];
          if (child.mode === 'enforce' && previous.mode !== 'enforce') paths.push('mode');
          if (child.parity && previous.parity) {
            const a = child.parity, b = previous.parity;
            if (a.minRows < b.minRows) paths.push('parity/minRows');
            if (duration(a.window) > duration(b.window)) paths.push('parity/window');
            if (a.maxDisagree > b.maxDisagree) paths.push('parity/maxDisagree');
            if (tiers[a.minTier] < tiers[b.minTier]) paths.push('parity/minTier');
          }
          for (const part of paths) {
            const path = `/daemons/${pointer(name)}/${part}`;
            if (!(policy.loosens ?? []).some((entry) => entry.path === path)) failure('policy-loosen-unapproved', path);
          }
        }
      }
      for (const [name, settings] of Object.entries(policy.daemons ?? {})) {
        Object.defineProperty(effective.daemons, name, { value: { ...(effective.daemons[name] ?? {}), ...structuredClone(settings) }, enumerable: true, configurable: true, writable: true });
      }
    }
    return { ok: true, effective };
  } catch (error) { return { ok: false, reason: error.reason, index, path: error.path }; }
}
export function closedOutcome(effective, daemon) {
  const settings = effective.daemons?.[daemon] ?? {};
  const lease = matches(PATTERNS.duration, settings.lease?.duration) ? structuredClone(settings.lease) : null;
  return { mode: settings.mode === 'enforce' ? 'enforce' : 'shadow', lease, promotable: settings.mode === 'enforce' && lease !== null && !!settings.parity };
}
export async function loadProfile(on, args, io) {
  if (on !== true) return { enabled: false };
  const refused = (reason, path, extra = {}) => ({ enabled: true, refused: { reason, path, ...extra } });
  async function read(name) {
    try { return parseStrict(await io.readText(name)); } catch { failure('unreadable', name); }
  }
  try {
    const profile = await read(args.profileName);
    validate(profile, shapes.profile);
    if (!isPin(args.expectProfile)) failure('invalid-digest', '/expectProfile');
    if (digestOf(profile).sha256 !== args.expectProfile.sha256) failure('stale-profile', '/expectProfile');
    const flow = await read(args.flowName);
    if (digestOf(flow).sha256 !== profile.flow.digest.sha256) failure('stale-flow', '/flow/digest');
    const chain = [];
    for (const name of args.policyNames) chain.push(await read(name));
    const result = resolvePolicy(chain);
    if (!result.ok) return refused(result.reason, result.path, { name: args.policyNames[result.index] });
    if (chain.at(-1).id !== profile.policy.uri || digestOf(chain.at(-1)).sha256 !== profile.policy.digest.sha256) failure('policy-chain-broken', '/policy');
    return { enabled: true, profile, flow, effective: result.effective, closed: closedOutcome(result.effective, profile.daemon) };
  } catch (error) { return refused(error.reason ?? 'unreadable', error.path ?? ''); }
}
