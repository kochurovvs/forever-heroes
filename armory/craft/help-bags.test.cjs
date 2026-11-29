'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const recommendBagUpgrades = require('./help-bags.cjs');

function hero(key, owner, professions = [], level = 20) {
  return {name: key, owner, status: 'ok', character: {slug: key, level,
    professions: {primaries: professions.map(name => ({name, tiers: [{skillPoints: 300}]})), secondaries: []}}};
}

function bag(slot, capacity = 8, extra = {}) {
  return {slot, itemId: 100 + slot, name: capacity + '-slot bag', capacity, kind: 'general', ...extra};
}

function recipe(itemId, capacity, extra = {}) {
  return {itemId, name: capacity + '-slot crafted bag', capacity, kind: 'general', requiredLevel: 0,
    profession: 'Tailoring', transferable: true, ...extra};
}

function fixture() {
  return {
    heroes: [hero('recipient', 'one'), hero('maker', 'two', ['Tailoring'])],
    bagState: {recipient: {status: 'known', bags: [bag(1)]}},
    recipes: [recipe(200, 10)],
    known: {maker: {Tailoring: [200]}}
  };
}

test('a known 8-slot bag can become a known craftable 10-slot bag, without mutating input', () => {
  const input = fixture();
  const before = structuredClone(input);
  const [result] = recommendBagUpgrades(input);
  assert.equal(result.r.capacity, 10);
  assert.deepEqual(result.makers, [{key: 'maker', name: 'maker'}]);
  assert.equal(result.maxUsefulQuantity, 1);
  assert.equal(result.replacements[0].old.capacity, 8);
  assert.equal(result.replacements[0].delta, 2);
  assert.equal(result.totalCapacityGain, 2);
  assert.equal(result.evidence.status, 'verified');
  assert.deepEqual(input, before);
});

test('missing inventory, unknown inventory and omitted slots never become inferred 8-slot or empty bags', () => {
  for (const bagState of [{}, {recipient: {status: 'unknown', bags: [bag(1)]}},
    {recipient: {status: 'known', bags: []}}, {recipient: {status: 'known', stale: true, bags: [bag(1)]}}]) {
    assert.deepEqual(recommendBagUpgrades({...fixture(), bagState}), []);
  }
  const [partial] = recommendBagUpgrades(fixture());
  assert.equal(partial.maxUsefulQuantity, 1, 'three omitted slots cannot become extra recommendations');
  assert.deepEqual(partial.evidence.comparedSlots, [1]);
});

test('only explicit empty slots qualify, and backpack and specialized slots are excluded', () => {
  const input = fixture();
  input.bagState.recipient.bags = [bag(0, 4), bag(1, 4, {kind: 'herbalism'}),
    {slot: 2, kind: 'general', capacity: 0},
    {slot: 3, kind: 'general', capacity: 0, occupied: false}, bag(5, 4)];
  const [result] = recommendBagUpgrades(input);
  assert.deepEqual(result.replacements.map(value => value.slot), [3]);
  assert.equal(result.replacements[0].old.occupied, false);
  assert.equal(result.replacements[0].delta, 10);
});

test('the largest eligible available bag is chosen and smaller slots are grouped once', () => {
  const input = fixture();
  input.bagState.recipient.bags = [bag(1, 8), bag(2, 6), bag(3, 12), bag(4, 14)];
  input.recipes.push(recipe(201, 12), recipe(202, 16), recipe(203, 20, {requiredLevel: 21}));
  input.known.maker.Tailoring.push(201, 203);
  input.heroes.push(hero('maker-two', 'three', ['Tailoring']));
  input.known['maker-two'] = {Tailoring: [201]};
  const results = recommendBagUpgrades(input);
  assert.equal(results.length, 1);
  const [result] = results;
  assert.equal(result.r.itemId, 201, 'a larger unlearned or level-locked bag is not available');
  assert.deepEqual(result.replacements.map(value => value.delta), [4, 6]);
  assert.equal(result.maxUsefulQuantity, 2);
  assert.equal(result.totalCapacityGain, 10);
  assert.equal(result.makers.length, 2, 'two alternative makers do not double the bag count');
});

test('same capacity, smaller capacity and inconsistent same-item comparisons are not upgrades', () => {
  for (const existing of [bag(1, 10), bag(1, 12), bag(1, 8, {itemId: 200})]) {
    const input = fixture();
    input.bagState.recipient.bags = [existing];
    assert.deepEqual(recommendBagUpgrades(input), []);
  }
});

test('skill level, a wrong output and knowledge without the profession cannot establish a maker', () => {
  for (const known of [{}, {maker: {Tailoring: []}}, {maker: {Tailoring: [201]}}, {maker: {Tailoring: null}}]) {
    assert.deepEqual(recommendBagUpgrades({...fixture(), known}), []);
  }
  const input = fixture();
  input.heroes[1].character.professions.primaries = [{name: 'Leatherworking'}];
  assert.deepEqual(recommendBagUpgrades(input), []);
});

test('same-owner characters and unknown owners do not become help from another player', () => {
  for (const owners of [['one', 'one'], [undefined, 'two'], ['one', undefined]]) {
    const input = fixture();
    [input.heroes[0].owner, input.heroes[1].owner] = owners;
    assert.deepEqual(recommendBagUpgrades(input), []);
  }
  const input = fixture();
  input.heroes[0].character.professions.primaries.push({name: 'Tailoring'});
  input.known.recipient = {Tailoring: [200]};
  assert.equal(recommendBagUpgrades(input).length, 1, 'like gear, the recipient may accept help despite its own profession');
});

test('unavailable or stale heroes cannot receive or supply a bag', () => {
  for (const index of [0, 1]) {
    for (const flags of [{stale: true}, {status: 'HTTP Error 404'}]) {
      const input = fixture();
      Object.assign(input.heroes[index], flags);
      assert.deepEqual(recommendBagUpgrades(input), []);
    }
  }
});

test('unknown level restrictions, binding, specialty and invalid capacities are rejected', () => {
  for (const change of [{requiredLevel: undefined}, {requiredLevel: -1}, {requiredLevel: 21},
    {transferable: false}, {transferable: undefined}, {kind: 'soul'}, {capacity: 0}, {capacity: 9.5}]) {
    const input = fixture();
    Object.assign(input.recipes[0], change);
    assert.deepEqual(recommendBagUpgrades(input), []);
  }
  const input = fixture();
  delete input.heroes[0].character.level;
  assert.deepEqual(recommendBagUpgrades(input), []);
});

test('duplicate slots and contradictory empty states cannot inflate the useful quantity', () => {
  const input = fixture();
  input.bagState.recipient.bags = [bag(1), bag(1, 6), bag(2),
    bag(3, 0, {occupied: false}), {slot: 4, capacity: 2, occupied: false, kind: 'general'}];
  const [result] = recommendBagUpgrades(input);
  assert.deepEqual(result.replacements.map(value => value.slot), [2]);
  assert.equal(result.maxUsefulQuantity, 1);
});

test('identical recipe routes collect all makers; conflicting capacities for one output are excluded', () => {
  const input = fixture();
  input.heroes.push(hero('leatherworker', 'three', ['Leatherworking']));
  input.known.leatherworker = {Leatherworking: [200]};
  input.recipes.push({...input.recipes[0], profession: 'Leatherworking'});
  assert.equal(recommendBagUpgrades(input)[0].makers.length, 2);
  input.recipes.push({...input.recipes[0], capacity: 12});
  assert.deepEqual(recommendBagUpgrades(input), []);
});
