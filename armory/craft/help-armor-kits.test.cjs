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
  const target = rows[0].targets[0];
  assert.equal(target.slot, 'chest');
  assert.deepEqual(target.item, {id: 100, name: 'Armor 100', itemLevel: null});
  assert.equal(target.evidence, 'empty');
  assert.equal(target.previous, null);
  assert.equal(target.comparison, 'direct');
  assert.deepEqual(target.changes, [{stat: 'Stamina', diff: 1}, {stat: 'Armor', diff: 8}]);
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

const medium = {...kit, itemId: 2313, name: 'Medium Armor Kit', requiredLevel: 5, requiredItemLevel: 0,
  effects: {Stamina: 2, Armor: 16}};
const mystic = {...kit, itemId: 270001, name: 'Mystic Medium Armor Kit', requiredLevel: 15, requiredItemLevel: 0,
  effects: {'Spell Power': 2, Armor: 16}};
const forceful = {...kit, itemId: 270002, name: 'Forceful Medium Armor Kit', requiredLevel: 15, requiredItemLevel: 0,
  effects: {'Attack Power': 4, Armor: 16}};
const heavy = {...kit, itemId: 4265, name: 'Heavy Armor Kit', requiredLevel: 20, requiredItemLevel: 15,
  effects: {Stamina: 3, Armor: 24}};
const kitCatalog = [kit, medium, mystic, forceful, heavy];
const permanentKit = recipe => ({enchantment_slot: {type: 'PERMANENT'}, source_item: {id: recipe.itemId}});
function specialized(className, trees, gear = {chest: armor(100, [])}, level = 30) {
  const entry = hero('friend', 'two', gear);
  Object.assign(entry.character, {level, class: {name: className},
    stats: {overview:[{enum:'STAMINA',value:{value:60}}]},
    specs: Object.entries(trees).map(([name, spentPoints]) => ({name, spentPoints}))});
  return entry;
}
function allKits(recipient, overrides = {}) {
  return run(recipient, {recipes: kitCatalog,
    known: {crafter: {Leatherworking: kitCatalog.map(recipe => recipe.itemId)}}, ...overrides});
}
const closeTo = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-8, `${actual} != ${expected}`);

test('one fitting learned kit is selected per slot, with no Light duplicate beside Medium', () => {
  const recipient = specialized('Shaman', {}, {chest: armor(100, []), foot: armor(101, [])});
  const rows = allKits(recipient);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].r.itemId, medium.itemId);
  assert.equal(rows[0].selection.basis, 'defensive-fallback');
  assert.equal(rows[0].maxUsefulQuantity, 2);
  assert.deepEqual(rows[0].targets.map(target => target.slot), ['chest', 'foot']);
  assert.equal(allKits(recipient, {known: {crafter: {Leatherworking: [kit.itemId]}}})[0].r.itemId, kit.itemId);
});

test('caster and physical choices use actual normalized talent-point weights', () => {
  const priest = allKits(specialized('Priest', {'Discipline': 2, 'Shadow Magic': 14}))[0];
  assert.equal(priest.r.itemId, mystic.itemId);
  assert.equal(priest.selection.basis, 'talent-weights');
  assert.deepEqual(priest.selection.trees, {Discipline: 2, Shadow: 14});
  closeTo(priest.selection.weights['Spell Power'], (2 * 1.3 + 14) / 16);
  const shaman = allKits(specialized('Shaman', {Enhancement: 14, Restoration: 8}))[0];
  assert.equal(shaman.r.itemId, forceful.itemId);
  closeTo(shaman.selection.weights['Attack Power'], 14 * 0.55 / 22);
  closeTo(shaman.selection.weights['Spell Power'], (14 * 0.25 + 8 * 1.3) / 22);
  assert.equal(allKits(specialized('Shaman', {'Elemental Combat': 18}))[0].r.itemId, mystic.itemId);
  assert.equal(allKits(specialized('Warrior', {Arms: 7, Protection: 9}))[0].r.itemId, medium.itemId);
});

test('Hunter generic AP uses the maximum of AP and RAP, without double counting', () => {
  const rows = allKits(specialized('Hunter', {'Beast Mastery': 15}));
  assert.equal(rows[0].r.itemId, forceful.itemId);
  closeTo(rows[0].selection.weights['Attack Power'], 0.5);
  closeTo(rows[0].targets[0].weighted.net, 4 * 0.5 + 16 * 0.01);
  assert.match(rows[0].selection.note, /не складываются/);
  const survival = allKits(specialized('Hunter', {Survival: 15}))[0];
  closeTo(survival.selection.weights['Attack Power'], 0.45);
});

test('class fallback is explicit, excludes pseudo-profiles, and never guesses a hybrid role', () => {
  const mage = allKits(specialized('Mage', {}))[0];
  assert.equal(mage.r.itemId, mystic.itemId);
  assert.equal(mage.selection.basis, 'class-fallback');
  closeTo(mage.selection.weights.Stamina, 0.3); // excludes Battle Mage pseudo-profiles
  for (const cls of ['Shaman', 'Druid', 'Paladin']) {
    const row = allKits(specialized(cls, {}))[0];
    assert.equal(row.r.itemId, medium.itemId);
    assert.equal(row.selection.basis, 'defensive-fallback');
  }
  const unrecognized = allKits(specialized('Shaman', {'Unknown tree': 12}))[0];
  assert.equal(unrecognized.r.itemId, medium.itemId);
  assert.equal(unrecognized.selection.basis, 'defensive-fallback');
});

test('Feral talent points are an orientation without inventing a cat or bear form', () => {
  const row = allKits(specialized('Druid', {Feral: 15}))[0];
  assert.equal(row.r.itemId, forceful.itemId);
  assert.deepEqual(row.selection.trees, {'Feral Combat': 15});
  assert.match(row.selection.note, /роль танка по одной ветке не определяется/);
  assert.doesNotMatch(row.selection.reason + row.selection.note, /кош|медвед|bear|cat/i);
});

test('only the selected kit actual makers are listed, and alts do not become helpers', () => {
  const recipient = specialized('Mage', {Fire: 10});
  const own = hero('own-alt', 'two', {}, ['Leatherworking']);
  const lightMaker = hero('light-maker', 'one', {}, ['Leatherworking']);
  const casterMaker = hero('caster-maker', 'three', {}, ['Leatherworking']);
  const input = {heroes: [recipient, own, lightMaker, casterMaker], recipes: kitCatalog,
    recipientKeys: ['friend'], known: {
      'own-alt': {Leatherworking: [mystic.itemId]}, 'light-maker': {Leatherworking: [kit.itemId]},
      'caster-maker': {Leatherworking: [mystic.itemId]}
    }};
  const rows = recommendArmorKits(input);
  assert.equal(rows[0].r.itemId, mystic.itemId);
  assert.deepEqual(rows[0].makers, [{key: 'caster-maker', name: 'caster-maker'}]);
  const withoutOtherCaster = recommendArmorKits({...input, heroes: [recipient, own, lightMaker]});
  assert.equal(withoutOtherCaster[0].r.itemId, kit.itemId);
  assert.deepEqual(withoutOtherCaster[0].makers, [{key: 'light-maker', name: 'light-maker'}]);
});

test('a known Light kit can receive a direct Medium upgrade even if nobody knows the old recipe', () => {
  const recipient = specialized('Shaman', {}, {chest: armor(100, [permanentKit(kit)])});
  const row = allKits(recipient, {known: {crafter: {Leatherworking: [medium.itemId]}}})[0];
  assert.equal(row.r.itemId, medium.itemId);
  assert.equal(row.evidence.status, 'verified');
  assert.equal(row.targets[0].evidence, 'known-kit');
  assert.equal(row.targets[0].comparison, 'direct');
  assert.deepEqual(row.targets[0].previous, {itemId: kit.itemId, name: kit.name, effects: kit.effects});
  assert.deepEqual(row.targets[0].changes, [{stat: 'Stamina', diff: 1}, {stat: 'Armor', diff: 8}]);
  assert.deepEqual(allKits(specialized('Shaman', {}, {chest: armor(100, [permanentKit(medium)])}),
    {known: {crafter: {Leatherworking: [medium.itemId]}}}), []);
});

test('Medium to Mystic reports an explicit Stamina tradeoff and per-target deltas', () => {
  const recipient = specialized('Mage', {Fire: 15}, {
    chest: armor(100, [permanentKit(medium)]), foot: armor(101, [])
  });
  const row = allKits(recipient)[0];
  assert.equal(row.r.itemId, mystic.itemId);
  assert.equal(row.targets.length, 2);
  assert.equal(row.evidence.status, 'needs-check');
  assert.equal(row.selection.conditional, true);
  const old = row.targets.find(target => target.slot === 'chest');
  assert.equal(old.comparison, 'tradeoff');
  assert.deepEqual(old.changes, [{stat: 'Stamina', diff: -2}, {stat: 'Spell Power', diff: 2}]);
  closeTo(old.weighted.gain, 2);
  closeTo(old.weighted.loss, 0.9);
  assert.equal(old.hpChange, -30);
  const empty = row.targets.find(target => target.slot === 'foot');
  assert.equal(empty.comparison, 'direct');
  assert.deepEqual(empty.changes, [{stat: 'Armor', diff: 16}, {stat: 'Spell Power', diff: 2}]);
  assert.deepEqual(row.perItemEffects, {'Spell Power': 2, Armor: 16});
});

test('known-kit mixed replacements require the shared 1.25 gain/loss margin, including the boundary', () => {
  const old = {...medium, itemId: 90001, effects: {Stamina: 8, Armor: 16}};
  const better = {...mystic, itemId: 90002, effects: {'Spell Power': 4.5, Armor: 16}};
  const recipient = specialized('Mage', {Fire: 15}, {chest: armor(100, [permanentKit(old)])});
  const input = {recipes: [old, better], known: {crafter: {Leatherworking: [better.itemId]}}};
  const row = allKits(recipient, input)[0];
  assert.equal(row.targets[0].comparison, 'tradeoff');
  closeTo(row.targets[0].weighted.gain, 1.25 * row.targets[0].weighted.loss);
  assert.ok(row.targets[0].weighted.ratio < 0.15); // .15 is not the gate
  const narrow = {...better, effects: {'Spell Power': 4.4999, Armor: 16}};
  assert.deepEqual(allKits(recipient, {...input, recipes: [old, narrow]}), []);
});

test('leveling/max weights change a mixed decision without assigning a new specialization', () => {
  const gear = {chest: armor(100, [permanentKit(heavy)])};
  const options = {known: {crafter: {Leatherworking: [mystic.itemId]}}};
  assert.deepEqual(allKits(specialized('Warlock', {Demonology: 40}, gear, 59), options), []);
  const row = allKits(specialized('Warlock', {Demonology: 40}, gear, 60), options)[0];
  assert.equal(row.selection.weightTier, 'max');
  assert.equal(row.targets[0].comparison, 'tradeoff');
  assert.deepEqual(row.selection.trees, {Demonology: 40});
});

test('character and target item level restrictions are separate and never inferred from equip requirements', () => {
  assert.equal(allKits(specialized('Mage', {Fire: 5}, undefined, 10))[0].r.itemId, medium.itemId);
  assert.equal(allKits(specialized('Mage', {}, undefined, 4))[0].r.itemId, kit.itemId);
  const base = armor(100, []);
  for (const extra of [{}, {requirements: {level: {value: 50}}}, {item_level: 14}]) {
    const row = allKits(specialized('Shaman', {}, {chest: {...base, ...extra}}))[0];
    assert.equal(row.r.itemId, medium.itemId);
  }
  for (const extra of [{item_level: 15, item_level_source: 'static-item-api'}, {itemLevel: 15}, {level: {value: 15}}]) {
    const row = allKits(specialized('Shaman', {}, {chest: {...base, ...extra}}))[0];
    assert.equal(row.r.itemId, heavy.itemId);
    assert.equal(row.targets[0].item.itemLevel, 15);
    if (extra.item_level_source) assert.equal(row.targets[0].item.itemLevelSource, 'static-item-api');
  }
  const high = {...heavy, requiredItemLevel: 35};
  assert.deepEqual(allKits(specialized('Shaman', {}, {chest: {...base, item_level: 34}}),
    {recipes: [high], known: {crafter: {Leatherworking: [high.itemId]}}}), []);
});

test('unknown or contradictory permanent enchantments remain protected with the full kit catalog', () => {
  for (const enchantments of [[{enchantment_slot: {type: 'PERMANENT'}, source_item: {id: 99999}}],
    [permanentKit(kit), permanentKit(medium)], [{enchantment_id: 999}],
    [{enchantment_slot: {type: 'TEMPORARY'}, source_item: {id: medium.itemId}}]]) {
    assert.deepEqual(allKits(specialized('Mage', {Fire: 15}, {chest: armor(100, enchantments)})), []);
  }
  const missing = allKits(specialized('Mage', {Fire: 15}, {chest: armor(100)}))[0];
  assert.equal(missing.evidence.status, 'needs-check');
  assert.equal(missing.targets[0].comparison, 'needs-check');
  assert.equal(missing.targets[0].previous, null);
  assert.deepEqual(allKits(specialized('Druid', {}, {chest: armor(100, [permanentKit(forceful)])})), []);
});

test('equivalent choices are deterministic and conflicting duplicate effect definitions are rejected', () => {
  const other = {...medium, itemId: 90000};
  const recipient = specialized('Shaman', {});
  const input = {recipes: [other, medium], known: {crafter: {Leatherworking: [other.itemId, medium.itemId]}}};
  assert.equal(allKits(recipient, input)[0].r.itemId, medium.itemId);
  assert.equal(allKits(recipient, {...input, recipes: [medium, other]})[0].r.itemId, medium.itemId);
  const conflict = {...medium, effects: {Stamina: 4, Armor: 16}};
  assert.deepEqual(allKits(recipient, {...input, recipes: [medium, conflict]}), []);
});

test('a missing Stamina baseline does not justify a mixed kit swap or promise exact HP', () => {
  const recipient = specialized('Mage', {Fire:15}, {
    chest:armor(100,[permanentKit(medium)]), foot:armor(101,[])});
  delete recipient.character.stats;
  const rows = allKits(recipient, {known:{crafter:{Leatherworking:[mystic.itemId]}}});
  assert.deepEqual(rows.flatMap(r => r.targets.map(t => t.slot)), ['foot']);
  const check = run(hero('friend','two',{chest:armor(100)}))[0].targets[0];
  assert.ok(!Object.hasOwn(check,'hpChange'));
});
