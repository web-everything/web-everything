import { describe, it, expect } from 'vitest';
import { deliveryLocusForScope } from '../repo-profile.mjs';

describe('#4649 deliveryLocusForScope', () => {
  it.each([
    ['we:a,plateau-app:b', { multiRepo: true, keys: ['we', 'plateau-app'] }],
    [['we:a', 'plateau-app:b'], { multiRepo: true, keys: ['we', 'plateau-app'] }],
    ['plateau-app:a,plateau-app:b', { multiRepo: false, keys: ['plateau-app'] }],
    ['', { multiRepo: false, keys: ['we'] }],
    [null, { multiRepo: false, keys: ['we'] }],
  ])('resolves %j without loading profiles', (scope, expected) => {
    expect(deliveryLocusForScope(scope)).toEqual(expected);
  });
});

describe('LS-GUARD delivery locus', () => {
  it('unregistered prefix is reported, never routed to we', () => {
    expect(deliveryLocusForScope('outside:src/a.mjs')).toEqual({ multiRepo: false, keys: [], unknown: ['outside'] });
  });
  it.each([['we:a,outside:b'], [['we:a', 'outside:b']]])('registered plus unregistered keeps the registered key and reports the rest: %j', scope => {
    expect(deliveryLocusForScope(scope)).toEqual({ multiRepo: false, keys: ['we'], unknown: ['outside'] });
  });
  it('unknown is de-duplicated and sorted in code-unit order', () => {
    expect(deliveryLocusForScope('zeta:a,Beta:b,zeta:c,alpha:d')).toEqual({ multiRepo: false, keys: [], unknown: ['Beta', 'alpha', 'zeta'] });
  });
  it('prefix match is case-sensitive', () => {
    expect(deliveryLocusForScope('WE:a')).toEqual({ multiRepo: false, keys: [], unknown: ['WE'] });
  });
  it('multi-repo plus unknown reports both', () => {
    expect(deliveryLocusForScope('we:a,plateau-app:b,outside:c')).toEqual({ multiRepo: true, keys: ['we', 'plateau-app'], unknown: ['outside'] });
  });
  it.each(['scripts/a.mjs', '', null, '1:2', ':a', 'unregistered/repo:a'])('entries with no prefix and empty scopes keep the we default, with no unknown field: %j', scope => {
    expect(deliveryLocusForScope(scope)).toEqual({ multiRepo: false, keys: ['we'] });
  });
  it.each(['scripts/a.mjs,outside:b', 'outside:b,scripts/a.mjs'])('a bare entry keeps its per-entry we beside an unknown prefix: %s', scope => {
    expect(deliveryLocusForScope(scope)).toEqual({ multiRepo: false, keys: ['we'], unknown: ['outside'] });
  });
  it('the prefix grammar admits underscores, as the loader does', () => {
    expect(deliveryLocusForScope('my_repo:a')).toEqual({ multiRepo: false, keys: [], unknown: ['my_repo'] });
  });
  it.each([['longshoreai/longshore:backlog/x.md', 'longshore'], ['plateauapp/plateau-app:src/x.mjs', 'plateau-app']])('registered slug heads resolve before the prefix grammar: %s', (scope, key) => {
    expect(deliveryLocusForScope(scope)).toEqual({ multiRepo: false, keys: [key] });
  });
});
