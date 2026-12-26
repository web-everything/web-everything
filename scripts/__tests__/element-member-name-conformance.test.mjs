// @vitest-environment node
// @repo-scanning-test scope=full — reads every block contract from disk, and imports none of them.
//
// A property or method of an element contract, or the field name of an attribute, must not take the name of a member
// of Element or HTMLElement (their own or an inherited one) with another type: an element that followed the contract
// would hide the built-in member, as `scroll: string` hid `scroll()`. The member names and types come from
// TypeScript's DOM library.
import { describe, expect, it } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const BLOCKS = 'src/_data/blocks';

/** Names that may stay, each for one contract and with its reason: `'contract.name': 'why'`. None is needed today. */
const EXCEPTIONS = {};

/** Every member of HTMLElement (which extends Element), with its type as the library writes it. */
function elementMembers() {
  const file = 'probe.ts';
  const options = { lib: ['lib.es2022.d.ts', 'lib.dom.d.ts'], types: [], strict: true, noEmit: true };
  const host = ts.createCompilerHost(options);
  const { getSourceFile } = host;
  host.getSourceFile = (name, version, ...rest) => (name === file
    ? ts.createSourceFile(file, 'declare const element: HTMLElement;', version, true)
    : getSourceFile.call(host, name, version, ...rest));
  const program = ts.createProgram([file], options, host);
  const checker = program.getTypeChecker();
  const [statement] = program.getSourceFile(file).statements;
  const [declaration] = statement.declarationList.declarations;
  return new Map(checker.getTypeAtLocation(declaration).getProperties().map((symbol) => [
    symbol.getName(),
    checker.typeToString(checker.getTypeOfSymbol(symbol), undefined, ts.TypeFormatFlags.NoTruncation),
  ]));
}

/** A list of entries or names, or an object keyed by name. */
const entries = (value) => (Array.isArray(value)
  ? value.map((entry) => (typeof entry === 'string' ? { name: entry } : entry))
  : Object.entries(value ?? {}).map(([name, entry]) => ({ name, ...entry })));

const contracts = () => readdirSync(join(ROOT, BLOCKS)).filter((name) => name.endsWith('.json')).sort()
  .map((name) => JSON.parse(readFileSync(join(ROOT, BLOCKS, name), 'utf8')));

/** The properties, methods and attribute field names of one contract that take a member's name with another type. */
function clashes(contract, members) {
  // An attribute's `fieldName` is the name of the property that goes with it.
  const fields = entries(contract.attributes)
    .filter(({ fieldName }) => fieldName)
    .map(({ fieldName, type }) => ({ name: fieldName, type }));
  return [...entries(contract.properties), ...entries(contract.methods), ...fields]
    .filter(({ name, type }) => members.has(name) && type !== members.get(name))
    .map(({ name, type }) => ({ contract: contract.id, name, type: type ?? 'none', builtIn: members.get(name) }));
}

describe('element contracts and the built-in members of an element', () => {
  const members = elementMembers();
  const key = ({ contract, name }) => `${contract}.${name}`;
  const found = contracts().flatMap((contract) => clashes(contract, members));

  it('reads the members, inherited ones included, from the type library', () => {
    expect(members.get('title')).toBe('string');
    for (const name of ['scroll', 'prefix', 'append', 'textContent', 'addEventListener', 'onclick', 'role']) {
      expect(members.has(name), name).toBe(true);
    }
  });

  it('sees a clashing property, method or field name, and passes one of the same type', () => {
    const sample = {
      id: 'sample',
      properties: [{ name: 'scroll', type: 'string' }, { name: 'title', type: 'string' }, { name: 'scrollMode', type: 'string' }],
      methods: { remove: { type: 'function' } },
      attributes: [{ name: 'tab-index', fieldName: 'tabIndex', type: 'string' }, { name: 'scroll', type: 'string' }],
    };
    expect(clashes(sample, members).map((clash) => clash.name)).toEqual(['scroll', 'remove', 'tabIndex']);
  });

  it('finds no property, method or field name that takes a member name with another type', () => {
    expect(found.filter((clash) => !Object.hasOwn(EXCEPTIONS, key(clash)))).toEqual([]);
  });

  it('keeps no exception that nothing needs, and none without a reason', () => {
    const needed = new Set(found.map(key));
    for (const [name, why] of Object.entries(EXCEPTIONS)) {
      expect(needed.has(name), name).toBe(true);
      expect(why.length, name).toBeGreaterThan(20);
    }
  });
});
