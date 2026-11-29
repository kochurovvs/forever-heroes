'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const recommend = require('./recommend.cjs');

// Dark Leather Tunic has 6 Agility and 78 Armor. For a leveling Combat rogue,
// the weights per point are 1 for Agility, 0.3 for Stamina and 0.01 for Armor.
function tunicOffers({agility, stamina, armor = 78, bonusArmor = 0, proc = false, trained = true}) {
  const recipient = {name:'Rogue', owner:'rogue', status:'ok', character:{
    slug:'rogue', level:25, class:{name:'Rogue'},
    stats:{overview:[{enum:'STAMINA', value:{value:40}}]},
    specs:trained ? [{name:'Combat', spentPoints:3, talents:[{name:'Precision', rank:3}]}] : [],
    gear:{chest:{name:'Equipped tunic', armor:{value:armor},
      stats:[['Agility',agility], ['Stamina',stamina], ['Bonus Armor',bonusArmor]]
        .map(([name,value])=>({type:{name},value})),
      spells:proc ? [{spell:{name:'Equipped effect'}}] : []}}
  }};
  const maker = {name:'Leatherworker', owner:'maker', status:'ok', character:{slug:'maker'}};
  return recommend([recipient,maker], {maker:{Leatherworking:[2317]}});
}

test('a gain for one action must also cover the whole trade with a 25% margin', () => {
  // +3 Agility pays exactly 125% of the cost of 8 Stamina. At 9 Stamina
  // the raw score is still positive but the margin no longer holds.
  assert.equal(tunicOffers({agility:3, stamina:8})[0]?.kind, 'role');
  assert.equal(tunicOffers({agility:3, stamina:9}).length, 0);
  assert.equal(tunicOffers({agility:5, stamina:12}).length, 0);
});

test('equipped effects with unknown value can still flag an otherwise lossless upgrade', () => {
  assert.equal(tunicOffers({agility:2, stamina:1, proc:true}).length, 0);
  assert.equal(tunicOffers({agility:2, stamina:0, proc:true})[0]?.kind, 'unknown');
});

test('moving the same amount between base and bonus armor incurs no trade cost', () => {
  assert.equal(tunicOffers({agility:3, stamina:8, armor:48, bonusArmor:30})[0]?.kind, 'role');
});

test('a hero without a talent scale can receive a direct upgrade', () => {
  assert.equal(tunicOffers({agility:2, stamina:0, trained:false})[0]?.kind, 'direct');
  assert.equal(tunicOffers({agility:2, stamina:1, trained:false}).length, 0);
});
