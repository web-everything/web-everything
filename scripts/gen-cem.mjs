#!/usr/bin/env node
/**
 * gen-cem.mjs — emit a Custom Elements Manifest (custom-elements.json, schema 2.1.0)
 * from the WE block protocols in src/_data/blocks.json.
 *
 * #653 (ratified by #626 Fork 1): WE adopts CEM as a `protocol` — the machine-readable
 * structural contract a block's `blocks.json` entry already carries (events / exports,
 * paired with implementsIntent / traits / webStandards), now projected into the de-facto
 * multi-vendor manifest consumed by api-viewer / Storybook / VS Code custom-data /
 * JetBrains web-types. One seam, many consumers (props-table block, the Technical
 * Configurator args panel, autodocs — all downstream, #627).
 *
 * The emit is a *projection* of the block-protocol fields that already exist — it never
 * invents data. A block is emitted as a CEM `custom-element` declaration (customElement:
 * true + tagName) ONLY when the block opts in — either `element: true` (the derived-default
 * marker, #843/#841 sub-shape B → tag = `<prefix>-<id>`) or an explicit `tagName` (a string,
 * or a list of `{ tag, class }` for multi-element blocks like `router` → `we-route-view` +
 * `we-route-outlet`). Element-ness is opt-in and orthogonal to `type` — never derived from it.
 * Otherwise it is a plain `class` declaration (no tag is ever fabricated — `registryName` is a
 * DI registry class name, NOT a custom-element tag). Events and exports map directly; WE-specific fields
 * (implementsIntent, traits, webStandards) are carried under a namespaced `x-webeverything`
 * extension so the core manifest stays spec-valid for external tooling.
 *
 * Output is DERIVED, deterministic data (sorted by block id, no timestamp), so the
 * committed file can't drift and a re-run over unchanged blocks is a no-op diff.
 *
 * Run: `npm run gen:cem`  (writes custom-elements.json at the repo root — the canonical
 * CEM location, discoverable via package.json "customElements").
 */
import { writeFileSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { dirname, join } from 'node:path';
import { resolvedComponentGroups, componentTokenGroups } from './lib/component-tokens.mjs';
import { loadBlocks } from './lib/blocks-loader.cjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const DATA = join(ROOT, 'src/_data');
const OUT = join(ROOT, 'custom-elements.json');
const SCHEMA_VERSION = '2.1.0';

/**
 * Map a block's `events` to CEM event descriptors. blocks.json carries events in two
 * shapes: an ARRAY of `{ name, class, detail, ... }` (or of plain names) and an OBJECT keyed by event name
 * `{ name: { class?, detail, ... } }`, where a plain text (`rationale`) is a remark and no event.
 * Normalize both to the same CEM event list.
 */
const eventEntries = (events) => {
  if (!events) return [];
  if (Array.isArray(events)) return events.map((e) => (typeof e === 'string' ? [e, {}] : [e.name, e]));
  return Object.entries(events).filter(([, e]) => e && typeof e === 'object');
};
const cemEvents = (events) =>
  eventEntries(events).map(([name, e]) => ({
    name,
    type: { text: e.class || 'CustomEvent' },
    ...(e.description ? { description: e.description } : {}),
  }));

/**
 * Project the block's authored **public-API surface** onto CEM member kinds (#801 Fork-1=B,
 * sharpened to the *public-API* line; #822 structural-surface ruling). A block author authors
 * only the surface they deliberately commit to as public — declarative API
 * (attributes/reflected-or-public properties/slots/cssProperties/cssParts); everything else is
 * assumed private and excluded by default (the #706 opt-in impl-scan adds private members later).
 *
 * Each authored array mirrors the CEM 2.1.0 member shape (no bespoke schema — #654
 * `consumesCemNotBespoke` / #801 I2): a string is sugar for `{ name }`; an object is passed
 * through with only the spec fields kept. Properties become CEM `members` of `kind: 'field'`
 * with `privacy: 'public'`; an attribute-reflected property carries `fieldName`/`reflects` so the
 * props-table can pair it with its attribute.
 *
 * `changedByUse: true` marks a name that the page sets and the reader's use changes too, such as `open` of a dialog: what
 * the page once set need not be what holds now. An attribute that only gives the start, as `value` of a field does, has no
 * mark, and its description says so; the property beside it has one. It goes under `x-webeverything`, as the core schema has no word for it.
 */
const asEntries = (val) => {
  if (!val) return [];
  if (Array.isArray(val)) return val.map((e) => (typeof e === 'string' ? { name: e } : e));
  // object keyed by member name → { name, ...rest }
  return Object.entries(val).map(([name, e]) => ({ name, ...(e && typeof e === 'object' ? e : {}) }));
};

const byUse = (e) => (e.changedByUse ? { 'x-webeverything': { changedByUse: true } } : {});

const cemAttributes = (b) =>
  asEntries(b.attributes).map((a) => ({
    name: a.name,
    ...(a.type ? { type: { text: a.type } } : {}),
    ...(a.description ? { description: a.description } : {}),
    ...(a.default !== undefined ? { default: String(a.default) } : {}),
    ...(a.fieldName ? { fieldName: a.fieldName } : {}),
    ...byUse(a),
  }));

/** A `readonly` that is a text such as "false" would read as true. The message gives the entry's place and nothing written in it. */
const checkReadonly = (b) => {
  const entries = asEntries(b.properties);
  const at = entries.findIndex((p) => p.readonly !== undefined && typeof p.readonly !== 'boolean');
  if (at >= 0) throw new Error(`properties, entry ${at + 1} of ${entries.length}: readonly must be true or false`);
};

/** Authored public properties → CEM members (privacy: public): fields, and methods where the entry says `kind: 'method'`. */
const cemMembers = (b) =>
  asEntries(b.properties).map((p) => (p.kind === 'method' ? {
    kind: 'method',
    name: p.name,
    privacy: 'public',
    ...(p.description ? { description: p.description } : {}),
  } : {
    kind: 'field',
    name: p.name,
    privacy: 'public',
    ...(p.type ? { type: { text: p.type } } : {}),
    ...(p.description ? { description: p.description } : {}),
    ...(p.default !== undefined ? { default: String(p.default) } : {}),
    ...(p.reflects ? { reflects: true } : {}),
    ...(p.readonly === true ? { readonly: true } : {}),
    ...(p.attribute ? { attribute: p.attribute } : {}),
    ...byUse(p),
  }));

const cemSlots = (b) =>
  asEntries(b.slots).map((s) => ({
    name: s.name,
    ...(s.description ? { description: s.description } : {}),
  }));

/** DTCG `$type` → CSS `syntax` for an emitted `@property`-style row (best-effort; omitted when unknown). */
const TYPE_SYNTAX = { dimension: '<length>', color: '<color>', number: '<number>', duration: '<time>' };

/** Authored styling API (the #801 public-API line) → CEM cssProperties. */
const cemAuthoredCssProperties = (b) =>
  asEntries(b.cssProperties).map((c) => ({
    name: c.name,
    ...(c.syntax ? { syntax: c.syntax } : {}),
    ...(c.default !== undefined ? { default: String(c.default) } : {}),
    ...(c.description ? { description: c.description } : {}),
  }));

/**
 * Token-tier cssProperties (#802): project each `componentTokens` group's resolved rows. The emitted
 * `default` is the alias-aware CSS value the component actually uses (`var(--radius-md)`, matching the
 * #403 compile), with the resolved literal carried in the description for external consumers.
 */
const cemTokenCssProperties = (b, tokenGroups) =>
  componentTokenGroups(b.componentTokens).flatMap((g) => (tokenGroups[g] || []).map((row) => ({
    name: row.name,
    ...(row.type && TYPE_SYNTAX[row.type] ? { syntax: TYPE_SYNTAX[row.type] } : {}),
    default: row.reference || row.resolved,
    description: row.reference
      ? `Component token aliasing \`${row.reference}\` — resolves to \`${row.resolved}\`.`
      : `Component token — \`${row.resolved}\`.`,
  })));

/**
 * Union the authored styling API with the token-tier rows (#802 amendment: neither side owns
 * `cssProperties`; the build emits the union, a clobber on either is a defect). Authored wins on a
 * name collision (the deliberately-committed contract is authoritative over the derived default).
 */
const cemCssProperties = (b, tokenGroups) => {
  const authored = cemAuthoredCssProperties(b);
  const names = new Set(authored.map((r) => r.name));
  return [...authored, ...cemTokenCssProperties(b, tokenGroups).filter((r) => !names.has(r.name))];
};

const cemCssParts = (b) =>
  asEntries(b.cssParts).map((p) => ({
    name: p.name,
    ...(p.description ? { description: p.description } : {}),
  }));

/**
 * The custom-element tag prefix. `we-` is the platform default (Config-Extends-Platform-Default,
 * #841); a consumer override (pretty legacy names like `page-nav`) lives consumer-side, not in the
 * WE value — see #844 (parameterized registration). WE authors only the derived default here.
 */
const TAG_PREFIX = 'we-';

/**
 * The custom-element tag(s) a block registers, normalized to `{ tag, className }[]` (#843).
 * - `element: true`  → one derived tag `<prefix>-<id>` (the authored default, sub-shape B).
 * - `tagName: "x"`   → one explicit tag (a non-derivable / override name).
 * - `tagName: [...]`  → N tags (multi-element blocks); each entry is a string (className paired by
 *   order from the block's element `exports`) or `{ tag, class }`.
 * - none             → not a custom element (a plain `class` declaration; no tag fabricated).
 * An entry whose class comes from another module than the block's names it as `implementedBy`.
 */
const elementTags = (b, declName) => {
  const tn = b.tagName;
  if (Array.isArray(tn)) {
    return tn.map((e, i) =>
      typeof e === 'string'
        ? { tag: e, className: (b.exports && b.exports[i]) || declName }
        : { tag: e.tag, className: e.class || (b.exports && b.exports[i]) || declName, module: e.implementedBy });
  }
  if (typeof tn === 'string') return [{ tag: tn, className: declName }];
  if (b.element === true) return [{ tag: `${TAG_PREFIX}${b.id}`, className: declName }];
  return [];
};

/**
 * The public surface of one element of a block. In a block with several elements an entry names those that have it in
 * `on`, by tag; an entry without `on` belongs to the first. A name in `on` that is no tag of the block (`template`, `a`)
 * says that the entry is on no element of the block, so the manifest leaves it out; the block's page shows it.
 */
const cemSurface = (b, tag, isFirst) => {
  const has = (entry) => (entry?.on ? entry.on.includes(tag) : isFirst);
  const pick = (list) => (Array.isArray(list) ? list.filter(has) : list && Object.fromEntries(Object.entries(list).filter(([, entry]) => has(entry))));
  const own = tag ? { attributes: pick(b.attributes), properties: pick(b.properties), slots: pick(b.slots), events: pick(b.events) } : b;
  return {
    ...(cemAttributes(own).length ? { attributes: cemAttributes(own) } : {}),
    ...(cemMembers(own).length ? { members: cemMembers(own) } : {}),
    ...(cemSlots(own).length ? { slots: cemSlots(own) } : {}),
    ...(cemEvents(own.events).length ? { events: cemEvents(own.events) } : {}),
  };
};

/** WE-specific block-protocol fields, namespaced so the core CEM stays spec-valid. */
const weExtension = (b) => {
  const x = {};
  if (b.implementsIntent) x.implementsIntent = b.implementsIntent;
  if (b.composesIntents) x.composesIntents = b.composesIntents;
  if (b.traits) x.traits = b.traits;
  // #936 (Fork 2 of #933): the behaviors a block CONSUMES (distinct from `traits`, which it PROVIDES).
  // Name mirrors `composesIntents`; `composesTraits` is rejected at the gate (The Map collision, #936).
  if (b.composesBehaviors) x.composesBehaviors = b.composesBehaviors;
  if (b.webStandards) x.webStandards = b.webStandards;
  if (b.type) x.blockType = b.type;
  if (b.status) x.status = b.status;
  return Object.keys(x).length ? { 'x-webeverything': x } : {};
};

/**
 * The CEM modules of one block: one keyed by its `implementedBy` impl path, and one more for each other
 * module that an element of the block names. A block whose main export is no element (a coordinator that
 * also has an element, like master-detail) keeps the declaration of that export; its element stands beside it.
 * `tokenGroups` is the webtheme component-token tier (`resolvedComponentGroups()`), for a block that names
 * `componentTokens` (#802).
 * A block that is a stylesheet alone has no module: there is no class and nothing to import.
 */
export const cemModules = (b, tokenGroups) => {
  checkReadonly(b);
  if (!tokenGroups && componentTokenGroups(b.componentTokens).length) throw new Error(`${b.id} names component tokens: give cemModules() their groups`);
  const path = b.implementedBy || `@frontierui/blocks/${b.id}/index.ts`;
  if (path.endsWith('.css')) return [];
  const declName = (b.exports && b.exports[0]) || b.name.replace(/\s+/g, '');
  const tags = elementTags(b, declName);
  const primary = tags[0];
  const mainIsElement = !primary || !b.exports?.length || tags.some((t) => t.className === declName);
  const about = { ...(b.summary ? { description: b.summary } : {}) };

  const declaration = {
    kind: 'class',
    name: primary ? primary.className : declName,
    ...(mainIsElement ? about : {}),
    ...(primary ? { customElement: true, tagName: primary.tag } : {}),
    ...cemSurface(b, primary?.tag, true),
    ...(cemCssProperties(b, tokenGroups).length ? { cssProperties: cemCssProperties(b, tokenGroups) } : {}),
    ...(cemCssParts(b).length ? { cssParts: cemCssParts(b) } : {}),
    ...(mainIsElement ? weExtension(b) : {}),
  };

  const exportsDecl = [
    { kind: 'js', name: declName, declaration: { name: declName, module: path } },
    ...(b.exports || [])
      .filter((name) => name !== declName)
      .map((name) => ({ kind: 'js', name, declaration: { name, module: path } })),
  ];

  // Multi-element blocks emit one extra custom-element declaration per additional tag
  // (router → route-view on the primary, route-outlet here), each with the surface that names it in `on`.
  const extraDecls = tags.slice(1).map(({ tag, className }) => ({
    kind: 'class',
    name: className,
    customElement: true,
    tagName: tag,
    ...cemSurface(b, tag, false),
  }));

  const own = mainIsElement ? [] : [{ kind: 'class', name: declName, ...about, ...weExtension(b) }];
  // A property of a class that is no element, such as a behavior on a native element, names that class as `class`.
  const classes = new Map();
  for (const p of asEntries(b.properties).filter((p) => p.class)) classes.set(p.class, [...(classes.get(p.class) || []), p]);
  for (const [name, properties] of classes) own.push({ kind: 'class', name, members: cemMembers({ properties }) });
  const elsewhere = new Map(); // module path → the elements that come from it
  for (const [i, decl] of [declaration, ...extraDecls].entries()) {
    const module = tags[i]?.module;
    if (!module || module === path) own.push(decl);
    else elsewhere.set(module, [...(elsewhere.get(module) || []), decl]);
  }

  return [
    { kind: 'javascript-module', path, declarations: own, exports: exportsDecl },
    ...[...elsewhere].map(([module, declarations]) => ({
      kind: 'javascript-module',
      path: module,
      declarations,
      exports: declarations.map(({ name }) => ({ kind: 'js', name, declaration: { name, module } })),
    })),
  ];
};

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const tokenGroups = await resolvedComponentGroups();
  const manifest = {
    schemaVersion: SCHEMA_VERSION,
    readme: 'Generated from src/_data/blocks/*.json by scripts/gen-cem.mjs (WE block protocols → CEM). Do not edit by hand.',
    // Assembled from the per-block specs (src/_data/blocks/<id>.json), #882 — was a single blocks.json.
    modules: [...loadBlocks()]
      .sort((a, b) => a.id.localeCompare(b.id))
      .flatMap((b) => cemModules(b, tokenGroups)),
  };

  writeFileSync(OUT, JSON.stringify(manifest, null, 2) + '\n');
  console.log(`✓ gen:cem — wrote custom-elements.json (${manifest.modules.length} module(s), schema ${SCHEMA_VERSION})`);
}
