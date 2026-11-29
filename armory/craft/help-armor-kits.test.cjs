'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const recommendArmorKits = require('./help-armor-kits.cjs');

const kit = {
  itemId: 2304, name: 'Light Armor Kit', profession: 'Leatherworking', transferable: true,
  requiredLevel: 0, slots: ['chest', 'leg', 'hand', 'foot'], effects: {Stamina: 1, Armor: 8},
  recipeUrl: 'https://example.test/light-armor-kit/', source: {basis: 'automatic-profession-skill'}
};
const armor = (id, enchantments) => ({
  id, name: 'Armor ' + id, item_class: {id: 4, name: 'Armor'}, item_subclass: {id: 1, name: 'Cloth'},
  ...(enchantments !== undefined ? {enchantments} : {})
});
const hero = (key, owner, gear = {}, professions = []) => ({
  owner, name: key, status: 'ok', character: {
    slug: key, level: 20, gear,
    professions: {primaries: professions.map(name => ({name, tiers: [{skillPoints: 300}]}))}
  }
});
function run(recipient, overrides = {}) {
  return recommendArmorKits({
    heroes: [hero('crafter', 'one', {}, ['Leatherworking']), recipient],
    recipes: [kit], known: {crafter: {Leatherworking: [2304]}},
    recipientKeys: [recipient.character.slug], ...overrides
  });
}

test('an explicitly empty enchantment list supports a verified kit on one occupied slot', () => {
  const rows = run(hero('friend', 'two', {chest: armor(100, [])}));
  assert.equal(rows.length, 1);
  assert.deepEqual(rows[0].targets, [{slot: 'chest', item: {id: 100, name: 'Armor 100'}, evidence: 'empty'}]);
  assert.equal(rows[0].evidence.status, 'verified');
  assert.deepEqual(rows[0].perItemEffects, {Stamina: 1, Armor: 8});
  assert.equal(rows[0].maxUsefulQuantity, 1);
  assert.deepEqual(rows[0].makers, [{key: 'crafter', name: 'crafter'}]);
});

test('missing enchantment data is a checkable possibility, never a confirmed empty slot', () => {
  const rows = run(hero('friend', 'two', {chest: armor(100), leg: armor(101, [])}));
  assert.equal(rows[0].evidence.status, 'needs-check');
  assert.deepEqual(rows[0].targets.map(target => target.evidence), ['not-reported', 'empty']);
  assert.equal(rows[0].maxUsefulQuantity, 2);
});

test('existing permanent enhancements and unclassified entries are never replaced', () => {
  const permanent = {enchantment_slot: {type: 'PERMANENT'}, source_item: {id: 2313}};
  const sameKit = {enchantment_slot: {type: 'PERMANENT'}, source_item: {id: 2304}};
  const unclassified = {enchantment_id: 999, display_string: 'Unknown improvement'};
  assert.deepEqual(run(hero('friend', 'two', {
    chest: armor(100, [permanent]), leg: armor(101, [sameKit]), hand: armor(102, [unclassified]), foot: armor(103, [null])
  })), []);
});

test('temporary-only improvements remain possible but require a permanent-slot check', () => {
  const temporary = {enchantment_slot: {type: 'TEMPORARY'}, source_item: {id: 999}};
  const rows = run(hero('friend', 'two', {chest: armor(100, [temporary])}));
  assert.equal(rows.length, 1);
  assert.equal(rows[0].targets[0].evidence, 'not-reported');
  assert.equal(rows[0].evidence.status, 'needs-check');
  assert.deepEqual(run(hero('friend', 'two', {
    chest: armor(100, [temporary, {enchantment_slot: {type: 'PERMANENT'}}])
  })), []);
});

test('skill points without the learned recipe, a stale maker, or a former profession confer no capability', () => {
  const recipient = hero('friend', 'two', {chest: armor(100, [])});
  assert.deepEqual(run(recipient, {known: {}}), []);
  const stale = {...hero('crafter', 'one', {}, ['Leatherworking']), stale: true};
  assert.deepEqual(run(recipient, {heroes: [stale, recipient]}), []);
  assert.deepEqual(run(recipient, {heroes: [hero('crafter', 'one'), recipient]}), []);
  assert.deepEqual(run(recipient, {known: {crafter: {Leatherworking: ['2304']}}}), []);
});

test('makers must be a different known owner and recipients must be current profiles', () => {
  assert.deepEqual(run(hero('friend', 'one', {chest: armor(100, [])})), []);
  assert.deepEqual(run(hero('friend', '', {chest: armor(100, [])})), []);
  const recipient = hero('friend', 'two', {chest: armor(100, [])});
  assert.deepEqual(run({...recipient, stale: true}), []);
  assert.deepEqual(run({...recipient, status: 'unavailable'}), []);
});

test('recipe requirements and transferability must be explicitly known and supported', () => {
  const recipient = hero('friend', 'two', {chest: armor(100, [])});
  for (const patch of [{requiredLevel: undefined}, {requiredLevel: null}, {requiredLevel: 21},
    {requiredLevel: '0'}, {profession: undefined}, {profession: 'Unknown'}, {transferable: false},
    {effects: {Stamina: -1, Armor: 8}}, {effects: {SpellPower: 3}}]) {
    assert.deepEqual(run(recipient, {recipes: [{...kit, ...patch}]}), []);
  }
  const unknownLevel = {...recipient, character: {...recipient.character, level: undefined}};
  assert.deepEqual(run(unknownLevel), []);
});

test('empty slots, unsupported equipment, contradictory metadata, and malformed enchantments are skipped', () => {
  const recipient = hero('friend', 'two', {
    head: armor(99, []), chest: {...armor(100, []), item_class: {id: 2, name: 'Weapon'}},
    leg: {...armor(101, []), inventory_type: {type: 'TWOHWEAPON'}},
    hand: armor(102, null), foot: {name: 'Unresolved item'}
  });
  assert.deepEqual(run(recipient), []);
  assert.deepEqual(run(hero('friend', 'two', {chest: null})), []);
});

test('alternative makers and duplicate slot declarations do not multiply the quantity', () => {
  const recipient = hero('friend', 'two', {chest: armor(100, []), foot: armor(101, [])});
  const rows = run(recipient, {
    heroes: [hero('crafter', 'one', {}, ['Leatherworking']), hero('other', 'three', {}, ['Leatherworking']), recipient],
    known: {crafter: {Leatherworking: [2304]}, other: {Leatherworking: [2304]}},
    recipes: {...kit, slots: ['chest', 'chest', 'foot', 'head']}, recipientKeys: new Set(['friend'])
  });
  assert.equal(rows.length, 1);
  assert.equal(rows[0].makers.length, 2);
  assert.equal(rows[0].maxUsefulQuantity, 2);
  assert.deepEqual(rows[0].targets.map(target => target.slot), ['chest', 'foot']);
  assert.deepEqual(run(recipient, {recipientKeys: ['someone-else']}), []);
});
