'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const catalog = require('./help-recipes.json');
const reagents = require('./help-reagents.cjs');
const kits = require('./help-armor-kits.cjs');
const bags = require('./help-bags.cjs');

const hero = (key, owner, professions = [], gear = {}) => ({
  name: key, owner, status: 'ok', character: {slug: key, level: 20, gear,
    professions: {primaries: professions.map(name => ({name, tiers: [{skillPoints: 300}]})), secondaries: []}}
});

test('catalogue learning metadata never substitutes for the helper actual known outputs', () => {
  const heroes = [hero('recipient', 'one'), hero('tailor', 'two', ['Tailoring']),
    hero('leatherworker', 'three', ['Leatherworking'])];
  const match = {h: {key: 'recipient', name: 'recipient'}, r: {id: 2583, name: 'Woolen Boots'},
    makers: [{key: 'tailor', name: 'tailor'}], kind: 'direct', label: 'Уверенная замена'};
  assert.equal(catalog.reagents.find(recipe => recipe.itemId === 2318).source.learning, 'with-profession');
  const input = {heroes, matches: [match], recipes: catalog.reagents};
  assert.deepEqual(reagents({...input, known: {}}), []);
  const rows = reagents({...input, known: {leatherworker: {Leatherworking: [2318]}}});
  assert.equal(rows.length, 1);
  assert.equal(rows[0].reagent.quantity, 2);
  assert.equal(rows[0].evidence.status, 'verified');
  assert.equal(rows[0].evidence.basis, 'known-output-and-missing-profession');
});

test('the automatic-looking armor-kit source still requires actual learned knowledge', () => {
  const heroes = [hero('recipient', 'one', [], {chest: {id: 100, name: 'Robe', enchantments: []}}),
    hero('leatherworker', 'two', ['Leatherworking'])];
  const input = {heroes, recipes: catalog.armorKits};
  assert.deepEqual(kits({...input, known: {}}), []);
  const rows = kits({...input, known: {leatherworker: {Leatherworking: [2304]}}});
  assert.equal(rows.length, 1);
  assert.equal(rows[0].evidence.status, 'verified');
  assert.deepEqual(rows[0].perItemEffects, {Stamina: 1, Armor: 8});
});

test('reviewed bags can be offered from recipe knowledge but an exact upgrade still needs observed inventory', () => {
  const heroes = [hero('recipient', 'one'), hero('tailor', 'two', ['Tailoring'])];
  const known = {tailor: {Tailoring: [4238,4240,4241]}};
  const bagState = {recipient: {status: 'known', bags: [
    {slot: 1, itemId: 4240, name: 'Woolen Bag', capacity: 8, kind: 'general'}
  ]}};
  assert.deepEqual(bags({heroes, known, recipes: catalog.bags}), []);
  const [offer]=bags.offers({heroes,known,recipes:catalog.bags});
  assert.equal(offer.r.itemId,4241);
  assert.equal(offer.r.capacity,10,'the current Green Woolen hotfix capacity is used');
  const [upgrade]=bags({heroes,known,bagState,recipes:catalog.bags});
  assert.equal(upgrade.totalCapacityGain,2);
  assert.equal(upgrade.maxUsefulQuantity,1);
});

test('the reviewed shoulders dependency is direct and catalogue evidence contains no demo data', () => {
  const shoulders = catalog.reagents.find(recipe => recipe.itemId === 4315);
  assert.ok(shoulders);
  assert.deepEqual(shoulders.reagents, [{itemId: 2319, quantity: 2}]);
  assert.equal(shoulders.profession, 'Tailoring');
  assert.doesNotMatch(JSON.stringify(catalog), /illustrative|demo|fixture|assumed/i);
});

test('a catalogued senior kit requires both the character and equipped item to meet their own levels', () => {
  const maker=hero('leatherworker','one',['Leatherworking']);
  const recipient=hero('mage','two',[],{chest:{id:100,name:'Robe',enchantments:[]}});
  recipient.character.class={name:'Mage'};
  recipient.character.specs=[{name:'Fire',spentPoints:20}];
  const input={heroes:[maker,recipient],recipes:catalog.armorKits,
    known:{leatherworker:{Leatherworking:[252452]}}};
  recipient.character.level=29;
  recipient.character.gear.chest.item_level=30;
  assert.deepEqual(kits(input),[],'a sufficiently high item level cannot replace the character requirement');
  recipient.character.level=30;
  recipient.character.gear.chest.item_level=14;
  assert.deepEqual(kits(input),[],'a sufficiently high character level cannot replace the item requirement');
  recipient.character.gear.chest.item_level=15;
  assert.equal(kits(input)[0].r.itemId,252452);
});
