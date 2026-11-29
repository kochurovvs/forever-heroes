'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const recommendReagentHelp = require('./help-reagents.cjs');

function hero(key, professions, extra = {}) {
  return {name: key, owner: key, status: 'ok', character: {
    slug: key, professions: {primaries: professions.map(name => ({name, tiers: [{skillPoints: 300}]})), secondaries: []}
  }, ...extra};
}

function fixture() {
  const heroes = [hero('recipient', ['Mining']), hero('maker', ['Leatherworking']), hero('helper', ['Alchemy'])];
  const matches = [{h: {key: 'recipient', name: 'Recipient'}, r: {id: 100, name: 'Useful gloves'},
    makers: [{key: 'maker', name: 'Maker'}], kind: 'role', label: 'Для ближних ударов', why: 'Useful in melee.'}];
  const recipes = [
    {itemId: 100, name: 'Useful gloves', profession: 'Leatherworking', transferable: true, outputQuantity: 1,
      reagents: [{itemId: 200, quantity: 3}], source: {url: 'https://example.test/gloves'}},
    {itemId: 200, name: 'Elixir', profession: 'Alchemy', transferable: true, outputQuantity: 2,
      reagents: [{itemId: 300, quantity: 1}], source: {url: 'https://example.test/elixir'}}
  ];
  const known = {helper: {Alchemy: [200]}};
  return {heroes, matches, recipes, known};
}

test('uses a verified recipe, retains the target verdict and rounds reagent crafts up', () => {
  const input = fixture();
  const before = structuredClone(input);
  const [result] = recommendReagentHelp(input);
  assert.deepEqual(result.makers, [{key: 'maker', name: 'maker'}]);
  assert.deepEqual(result.helpers, [{key: 'helper', name: 'helper'}]);
  assert.equal(result.reagent.quantity, 3);
  assert.equal(result.reagent.craftCount, 2);
  assert.equal(result.reagent.producedQuantity, 4);
  assert.equal(result.evidence.status, 'verified');
  assert.equal(result.evidence.source.url, 'https://example.test/elixir');
  assert.strictEqual(result.target.h, input.matches[0].h);
  assert.strictEqual(result.target.r, input.matches[0].r);
  assert.equal(result.target.verdict.kind, 'role');
  assert.deepEqual(input, before, 'input data must not be mutated');
});

test('profession level, another output and an inaccessible recipe book do not prove knowledge', () => {
  for (const known of [{}, {helper: {Alchemy: []}}, {helper: {Alchemy: [201]}}, {helper: {Alchemy: null}}]) {
    assert.deepEqual(recommendReagentHelp({...fixture(), known}), []);
  }
  const input = fixture();
  input.heroes[2].character.professions.primaries = [{name: 'Herbalism'}];
  assert.deepEqual(recommendReagentHelp(input), [], 'a former recipe does not survive losing the profession');
});

test('a maker with the reagent profession is excluded even when its own recipe is unknown', () => {
  const input = fixture();
  input.heroes[1].character.professions.primaries.push({name: 'Alchemy'});
  assert.deepEqual(recommendReagentHelp(input), []);
});

test('a maker with any alternative producing profession is excluded', () => {
  const input = fixture();
  input.heroes[1].character.professions.primaries.push({name: 'Engineering'});
  input.recipes.push({...input.recipes[1], profession: 'Engineering', outputQuantity: undefined});
  assert.deepEqual(recommendReagentHelp(input), [], 'unknown alternative yield cannot prove inability to make it');
});

test('unknown maker profession data does not prove the profession is absent', () => {
  const input = fixture();
  delete input.heroes[1].character.professions.primaries;
  assert.deepEqual(recommendReagentHelp(input), []);
});

test('stale or inaccessible heroes cannot receive, supply or make the recommended item', () => {
  for (const index of [0, 1, 2]) {
    for (const flags of [{stale: true}, {status: 'HTTP Error 404'}]) {
      const input = fixture();
      Object.assign(input.heroes[index], flags);
      assert.deepEqual(recommendReagentHelp(input), []);
    }
  }
});

test('untradeable or unclassified outputs, unknown quantities and yields are skipped', () => {
  for (const transferable of [false, undefined]) {
    const input = fixture();
    input.recipes[1].transferable = transferable;
    assert.deepEqual(recommendReagentHelp(input), []);
  }
  for (const value of [undefined, null, 0, -1, 1.5, NaN, Infinity, '2']) {
    const missingYield = fixture();
    missingYield.recipes[1].outputQuantity = value;
    assert.deepEqual(recommendReagentHelp(missingYield), []);
    const missingQuantity = fixture();
    missingQuantity.recipes[0].reagents[0].quantity = value;
    assert.deepEqual(recommendReagentHelp(missingQuantity), []);
  }
});

test('alternatives and duplicate matches are grouped without multiplying the quantity', () => {
  const input = fixture();
  input.heroes.push(hero('maker-two', ['Leatherworking']), hero('helper-two', ['Alchemy']));
  input.matches[0].makers.push({key: 'maker-two'}, {key: 'maker'});
  input.matches.push(structuredClone(input.matches[0]));
  input.known['helper-two'] = {Alchemy: [200]};
  const results = recommendReagentHelp(input);
  assert.equal(results.length, 1);
  assert.equal(results[0].makers.length, 2);
  assert.equal(results[0].helpers.length, 2);
  assert.equal(results[0].reagent.quantity, 3);
  assert.equal(results[0].reagent.craftCount, 2);
});

test('the final recipient may supply the reagent to its maker', () => {
  const input = fixture();
  input.heroes[0].character.professions.primaries.push({name: 'Alchemy'});
  input.known = {recipient: {Alchemy: [200]}};
  assert.deepEqual(recommendReagentHelp(input)[0].helpers, [{key: 'recipient', name: 'recipient'}]);
});

test('only direct craftable reagents are included, not a recursive ingredient or a vendor item', () => {
  const input = fixture();
  input.recipes[0].reagents.push({itemId: 400, quantity: 5});
  input.recipes.push({itemId: 300, name: 'Processed input', profession: 'Mining', transferable: true,
    outputQuantity: 1, reagents: []});
  input.known.recipient = {Mining: [300, 400]};
  assert.deepEqual(recommendReagentHelp(input).map(result => result.reagent.itemId), [200]);
});

test('conflicting yields and alternative final ingredient quantities are not combined', () => {
  const conflictingYield = fixture();
  conflictingYield.recipes.push({...conflictingYield.recipes[1], outputQuantity: 1});
  assert.deepEqual(recommendReagentHelp(conflictingYield), []);
  const conflictingRequirement = fixture();
  conflictingRequirement.recipes.push({...conflictingRequirement.recipes[0], reagents: [{itemId: 200, quantity: 5}]});
  assert.deepEqual(recommendReagentHelp(conflictingRequirement), []);
});

test('duplicate ingredient rows and unsafe produced counts cannot create a misleading quantity', () => {
  const duplicate = fixture();
  duplicate.recipes[0].reagents.push({itemId: 200, quantity: 3});
  assert.deepEqual(recommendReagentHelp(duplicate), []);
  const overflow = fixture();
  overflow.recipes[0].reagents[0].quantity = Number.MAX_SAFE_INTEGER;
  assert.deepEqual(recommendReagentHelp(overflow), []);
});

test('a complete final batch is required when one craft produces multiple final items', () => {
  const input = fixture();
  input.recipes[0].outputQuantity = 2;
  const [result] = recommendReagentHelp(input);
  assert.equal(result.target.quantity, 1);
  assert.equal(result.target.outputQuantity, 2);
  assert.equal(result.reagent.quantity, 3, 'materials for one full craft, not half of a craft');
});
